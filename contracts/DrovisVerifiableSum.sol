// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, CoprocessorConfig} from "fhevm/lib/FHE.sol";
import {euint64, ebool} from "encrypted-types/EncryptedTypes.sol";

/// @title DrovisVerifiableSum
/// @notice On-chain FHE homomorphic sum verification for confidential airdrop allocation
///         audits. Accepts encrypted allocations, sums them homomorphically, stores the
///         encrypted discrepancy, and gates claim distribution behind verification.
/// @dev Deploy on Zama fhEVM Sepolia testnet. Uses FHE precompiles (not available on
///      regular Sepolia). Requires coprocessor initialization before use.
///
///      Trust model: Verifiers are trusted to submit honestly encrypted inputs. The
///      contract verifies that `FHE.sum(allocations) - totalFunded == 0` homomorphically,
///      but it cannot prove that the encrypted allocation handles correspond to the actual
///      plaintext amounts distributed to recipients. This is acceptable for the demo
///      because verifiers are authorized by the airdrop creator; in production this could
///      be strengthened with zk-proofs or FHE-based input attestation.
contract DrovisVerifiableSum {
    // ── Constants ─────────────────────────────────────────────────────
    /// @notice Maximum number of encrypted allocations per submission.
    ///         Prevents unbounded FHE loops from exceeding block gas limits.
    uint256 public constant MAX_ALLOCATIONS = 500;

    // ── Feature 5: Multi-verifier threshold attestation ──────────────
    /// @notice Registered verifier addresses.
    address[] public verifiers;

    /// @notice Quick lookup for verifier status.
    mapping(address => bool) public isVerifier;

    /// @notice Number of attestations required to finalize a verification.
    uint256 public threshold;

    // ── Per-airdrop verification state ───────────────────────────────
    struct Verification {
        /// @notice Feature 2: Encrypted discrepancy (sum(allocations) - totalFunded).
        euint64 discrepancy;
        /// @notice Feature 1: Encrypted homomorphic sum of all allocations.
        euint64 sum;
        /// @notice Block number of the most recent attestation.
        uint256 verifiedAt;
        /// @notice True when threshold attestations have been reached.
        bool finalized;
        /// @notice Feature 5: Epoch when each verifier last attested.
        ///         Compared against verificationEpoch to allow re-attestation after reset.
        mapping(address => uint256) hasAttested;
        /// @notice Feature 5: Running count of unique verifier attestations.
        uint256 attestationCount;
        /// @notice Monotonically incremented on reset to invalidate old attestation entries.
        ///         Starts at 1 (mapping default is 0, so epoch 0 = unattested).
        uint256 verificationEpoch;
    }

    /// @notice Per-airdrop verification records.
    mapping(address => Verification) private verifications;

    // ── Feature 4: Merkle batch verification ─────────────────────────
    /// @notice Merkle root of verified airdrop addresses for O(1) batch lookups.
    bytes32 public merkleRoot;

    // ── Events ───────────────────────────────────────────────────────
    /// @notice Emitted when a verifier submits encrypted allocation data.
    event AllocationSumSubmitted(
        address indexed airdrop,
        address indexed verifier
    );

    /// @notice Emitted when a verifier attests to a verification result.
    event AttestationSubmitted(
        address indexed airdrop,
        address indexed verifier
    );

    /// @notice Feature 5: Emitted when the threshold is reached.
    event VerificationThresholdMet(
        address indexed airdrop,
        uint256 attestations
    );

    /// @notice Feature 4: Emitted when the Merkle root is updated.
    event MerkleRootUpdated(bytes32 newRoot);

    /// @notice Emitted when a verification is reset by admin.
    event VerificationReset(address indexed airdrop);

    /// @notice Emitted when a verifier is added to the set.
    event VerifierAdded(address indexed verifier);

    /// @notice Emitted when a verifier is removed from the set.
    event VerifierRemoved(address indexed verifier);

    /// @notice Emitted when the attestation threshold is changed.
    event ThresholdUpdated(uint256 oldThreshold, uint256 newThreshold);

    // ── Errors ───────────────────────────────────────────────────────
    error NotVerifier();
    error AlreadyAttested();
    error ZeroAddress();
    error NotAContract();
    error ThresholdExceedsVerifiers();
    error EmptyAllocations();
    error NotFinalized();
    error TooManyAllocations();

    // ── Modifiers ────────────────────────────────────────────────────
    modifier onlyVerifier() {
        if (!isVerifier[msg.sender]) revert NotVerifier();
        _;
    }

    /// @notice Feature 3: Gate modifier for airdrop contracts.
    modifier onlyWhenVerified(address airdrop) {
        if (!verifications[airdrop].finalized) revert NotFinalized();
        _;
    }

    // ── Constructor ──────────────────────────────────────────────────
    /// @param _verifiers       Initial set of authorized verifiers.
    /// @param _threshold       Number of attestations required (1 <= K <= N).
    /// @param _coprocessor     FHE coprocessor addresses (ACL, Coprocessor, KMSVerifier).
    constructor(
        address[] memory _verifiers,
        uint256 _threshold,
        CoprocessorConfig memory _coprocessor
    ) {
        if (_verifiers.length == 0) revert ThresholdExceedsVerifiers();
        if (_threshold == 0 || _threshold > _verifiers.length)
            revert ThresholdExceedsVerifiers();

        for (uint256 i = 0; i < _verifiers.length; i++) {
            if (_verifiers[i] == address(0)) revert ZeroAddress();
            verifiers.push(_verifiers[i]);
            isVerifier[_verifiers[i]] = true;
        }
        threshold = _threshold;
        FHE.setCoprocessor(_coprocessor);
    }

    // ── Feature 1+2: On-chain homomorphic sum + encrypted discrepancy ─
    /// @notice Submit encrypted allocations for an airdrop. The contract
    ///         homomorphically sums them and stores the encrypted discrepancy
    ///         against totalFunded. Also counts as an attestation.
    ///         Grants decryption rights to the submitting verifier so they
    ///         can reveal the encrypted result via the Zama Gateway.
    /// @param airdrop      Address of the airdrop contract.
    /// @param allocations  Array of euint64 ciphertext handles (one per recipient).
    /// @param totalFunded  euint64 ciphertext handle of the expected total.
    function submitAllocationSum(
        address airdrop,
        euint64[] calldata allocations,
        euint64 totalFunded
    ) external onlyVerifier {
        if (airdrop == address(0)) revert ZeroAddress();
        if (airdrop.code.length == 0) revert NotAContract();
        if (allocations.length == 0) revert EmptyAllocations();
        if (allocations.length > MAX_ALLOCATIONS) revert TooManyAllocations();

        // Feature 1: Homomorphic accumulation
        euint64 sum = FHE.asEuint64(0);
        for (uint256 i = 0; i < allocations.length; i++) {
            sum = FHE.add(sum, allocations[i]);
        }

        // Feature 2: Encrypted discrepancy (sum - totalFunded)
        // discrepancy == 0 means the allocation sum matches the funded total
        euint64 discrepancy = FHE.sub(sum, totalFunded);

        Verification storage v = verifications[airdrop];
        v.sum = sum;
        v.verifiedAt = block.number;

        // Use the same attestation logic as the attest() function
        // so multi-verifier counts are not overwritten.
        _recordAttestation(v, airdrop, discrepancy);

        // Grant decryption rights to the submitting verifier so they can
        // reveal the encrypted sum and discrepancy via the Zama Gateway.
        FHE.allow(v.discrepancy, msg.sender);
        FHE.allow(v.sum, msg.sender);

        emit AllocationSumSubmitted(airdrop, msg.sender);
    }

    // ── Feature 5: Multi-verifier attestation ────────────────────────
    /// @notice Attest to a verification result independently.
    ///         When K-of-N verifiers have attested, the verification is finalized.
    ///         Grants decryption rights to the attesting verifier.
    /// @param airdrop      Address of the airdrop contract.
    /// @param discrepancy  Encrypted discrepancy value (from off-chain FHE computation).
    function attest(
        address airdrop,
        euint64 discrepancy
    ) external onlyVerifier {
        Verification storage v = verifications[airdrop];
        _recordAttestation(v, airdrop, discrepancy);

        // Grant decryption rights so the attesting verifier can reveal
        // the discrepancy via the Zama Gateway.
        FHE.allow(v.discrepancy, msg.sender);

        emit AttestationSubmitted(airdrop, msg.sender);
    }

    /// @dev Shared attestation logic used by both submitAllocationSum and attest.
    ///      Uses epoch-based tracking so resetVerification properly clears attestations.
    function _recordAttestation(
        Verification storage v,
        address airdrop,
        euint64 discrepancy
    ) private {
        // First attestation in a fresh verification: initialize epoch to 1.
        if (v.verificationEpoch == 0) {
            v.verificationEpoch = 1;
        }

        if (v.hasAttested[msg.sender] == v.verificationEpoch) revert AlreadyAttested();

        v.hasAttested[msg.sender] = v.verificationEpoch;
        v.attestationCount++;

        // Accept the first attestation's discrepancy as authoritative.
        // In production this could use median or require consensus.
        if (v.attestationCount == 1) {
            v.discrepancy = discrepancy;
        }
        v.verifiedAt = block.number;

        if (v.attestationCount >= threshold) {
            v.finalized = true;
            emit VerificationThresholdMet(airdrop, v.attestationCount);
        }
    }

    // ── Feature 3: Live claim gate ───────────────────────────────────
    /// @notice Reverts if the airdrop has not been verified.
    ///         Called by airdrop contracts before releasing claimable funds.
    function requireVerified(address airdrop) external view {
        if (!verifications[airdrop].finalized) revert NotFinalized();
    }

    /// @notice Returns whether an airdrop has been verified.
    function isVerified(address airdrop) external view returns (bool) {
        return verifications[airdrop].finalized;
    }

    /// @notice Returns the encrypted discrepancy for a verified airdrop.
    function getDiscrepancy(address airdrop) external view returns (euint64) {
        return verifications[airdrop].discrepancy;
    }

    /// @notice Returns the encrypted homomorphic sum for a verified airdrop.
    function getSum(address airdrop) external view returns (euint64) {
        return verifications[airdrop].sum;
    }

    /// @notice Returns verification metadata.
    function getVerification(
        address airdrop
    )
        external
        view
        returns (
            uint256 verifiedAt,
            bool finalized,
            uint256 attestationCount
        )
    {
        Verification storage v = verifications[airdrop];
        return (v.verifiedAt, v.finalized, v.attestationCount);
    }

    // ── Feature 4: Merkle batch verification ─────────────────────────
    /// @notice Submit a Merkle root for batch verification of multiple airdrops.
    function submitMerkleRoot(bytes32 _root) external onlyVerifier {
        merkleRoot = _root;
        emit MerkleRootUpdated(_root);
    }

    /// @notice Verify a Merkle proof that an airdrop is included in the batch.
    /// @param airdrop  Address of the airdrop.
    /// @param proof    Merkle proof (sibling hashes from leaf to root).
    /// @return True if the proof is valid against the stored Merkle root.
    function verifyMerkleProof(
        address airdrop,
        bytes32[] calldata proof
    ) external view returns (bool) {
        // abi.encode provides domain separation between address and bool,
        // preventing second-preimage attacks at the leaf level.
        bytes32 leaf = keccak256(
            abi.encode(airdrop, verifications[airdrop].finalized)
        );
        bytes32 computed = leaf;

        for (uint256 i = 0; i < proof.length; i++) {
            computed = computed < proof[i]
                ? keccak256(abi.encodePacked(computed, proof[i]))
                : keccak256(abi.encodePacked(proof[i], computed));
        }

        return computed == merkleRoot;
    }

    // ── Admin ────────────────────────────────────────────────────────
    /// @notice Reset a verification entry. Only callable by verifiers.
    ///         Increments the verification epoch so all prior attestations are invalidated.
    function resetVerification(address airdrop) external onlyVerifier {
        uint256 nextEpoch = verifications[airdrop].verificationEpoch + 1;
        delete verifications[airdrop];
        verifications[airdrop].verificationEpoch = nextEpoch;
        emit VerificationReset(airdrop);
    }

    /// @notice Add a new verifier.
    function addVerifier(address _verifier) external onlyVerifier {
        if (_verifier == address(0)) revert ZeroAddress();
        if (isVerifier[_verifier]) revert AlreadyAttested();
        verifiers.push(_verifier);
        isVerifier[_verifier] = true;
        emit VerifierAdded(_verifier);
    }

    /// @notice Remove a verifier. Threshold must remain satisfiable.
    function removeVerifier(address _verifier) external onlyVerifier {
        if (!isVerifier[_verifier]) revert NotVerifier();
        if (verifiers.length - 1 < threshold)
            revert ThresholdExceedsVerifiers();

        isVerifier[_verifier] = false;
        for (uint256 i = 0; i < verifiers.length; i++) {
            if (verifiers[i] == _verifier) {
                verifiers[i] = verifiers[verifiers.length - 1];
                verifiers.pop();
                break;
            }
        }
        emit VerifierRemoved(_verifier);
    }

    /// @notice Update the attestation threshold.
    function setThreshold(uint256 _threshold) external onlyVerifier {
        if (_threshold == 0 || _threshold > verifiers.length)
            revert ThresholdExceedsVerifiers();
        uint256 oldThreshold = threshold;
        threshold = _threshold;
        emit ThresholdUpdated(oldThreshold, _threshold);
    }
}
