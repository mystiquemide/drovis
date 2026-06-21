// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Test, console2} from "forge-std/Test.sol";
import {DrovisVerifiableSum} from "../contracts/DrovisVerifiableSum.sol";
import {CoprocessorConfig} from "fhevm/lib/Impl.sol";
import {euint64} from "encrypted-types/EncryptedTypes.sol";

/// @notice Tests for DrovisVerifiableSum V5.
///         Covers access control, epoch-based reset, admin, Merkle, validation.
///         FHE-specific tests are marked with _fhe suffix and use the deployed Sepolia
///         contract (0xC467...) via cast for integration testing.
contract DrovisVerifiableSumTest is Test {
    DrovisVerifiableSum public sum;
    address public v1 = address(0x1001);
    address public v2 = address(0x1002);
    address public v3 = address(0x1003);
    address public nonV = address(0x9999);
    address public airdrop;

    function setUp() public {
        airdrop = address(new MockContract());

        // Deploy no-op mocks at coprocessor addresses so FHE.allow() and
        // related FHE calls succeed in the test environment (no real precompiles).
        MockACL acl = new MockACL();
        vm.etch(address(0x1111), address(acl).code);
        vm.etch(address(0x2222), address(acl).code);
        vm.etch(address(0x3333), address(acl).code);

        address[] memory verifiers = new address[](3);
        verifiers[0] = v1;
        verifiers[1] = v2;
        verifiers[2] = v3;

        sum = new DrovisVerifiableSum(
            verifiers,
            2,
            CoprocessorConfig({
                ACLAddress: address(0x1111),
                CoprocessorAddress: address(0x2222),
                KMSVerifierAddress: address(0x3333)
            })
        );
    }

    // ═══════════════════════════════════════════════════════════════════
    // Constructor
    // ═══════════════════════════════════════════════════════════════════

    function test_constructor() public {
        assertEq(sum.threshold(), 2);
        assertTrue(sum.isVerifier(v1));
        assertTrue(sum.isVerifier(v2));
        assertTrue(sum.isVerifier(v3));
        assertFalse(sum.isVerifier(nonV));
    }

    function test_constructor_revertsEmpty() public {
        address[] memory empty = new address[](0);
        vm.expectRevert(DrovisVerifiableSum.ThresholdExceedsVerifiers.selector);
        new DrovisVerifiableSum(empty, 1, _config());
    }

    function test_constructor_revertsThresholdZero() public {
        address[] memory v = new address[](1);
        v[0] = v1;
        vm.expectRevert(DrovisVerifiableSum.ThresholdExceedsVerifiers.selector);
        new DrovisVerifiableSum(v, 0, _config());
    }

    // ═══════════════════════════════════════════════════════════════════
    // Feature 5: Attestation + epoch-based reset
    // ═══════════════════════════════════════════════════════════════════

    function test_attest_doubleAttest_reverts() public {
        bytes32 dummy = bytes32(uint256(1));
        vm.prank(v1);
        sum.attest(airdrop, _e64(dummy));
        vm.prank(v1);
        vm.expectRevert(DrovisVerifiableSum.AlreadyAttested.selector);
        sum.attest(airdrop, _e64(dummy));
    }

    function test_attest_afterReset_allowsReattest() public {
        vm.prank(v1);
        sum.attest(airdrop, _e64(bytes32(uint256(1))));
        vm.prank(v1);
        sum.resetVerification(airdrop);
        vm.prank(v1);
        sum.attest(airdrop, _e64(bytes32(uint256(2))));
        (, , uint256 c) = sum.getVerification(airdrop);
        assertEq(c, 1);
    }

    function test_attest_thresholdMet() public {
        bytes32 d = bytes32(uint256(0x01));
        vm.prank(v1);
        sum.attest(airdrop, _e64(d));
        assertFalse(sum.isVerified(airdrop));
        vm.prank(v2);
        sum.attest(airdrop, _e64(d));
        assertTrue(sum.isVerified(airdrop));
    }

    function test_attest_multipleResets() public {
        bytes32 d = bytes32(uint256(0x01));
        vm.prank(v1);
        sum.attest(airdrop, _e64(d));
        vm.startPrank(v1);
        sum.resetVerification(airdrop);
        sum.resetVerification(airdrop);
        sum.resetVerification(airdrop);
        vm.stopPrank();
        vm.prank(v1);
        sum.attest(airdrop, _e64(d));
        (, , uint256 c) = sum.getVerification(airdrop);
        assertEq(c, 1);
    }

    // ═══════════════════════════════════════════════════════════════════
    // Feature 3: Live claim gate
    // ═══════════════════════════════════════════════════════════════════

    function test_requireVerified_reverts_notFinalized() public {
        vm.expectRevert(DrovisVerifiableSum.NotFinalized.selector);
        sum.requireVerified(airdrop);
    }

    function test_requireVerified_passes_finalized() public {
        bytes32 d = bytes32(uint256(0x01));
        vm.prank(v1);
        sum.attest(airdrop, _e64(d));
        vm.prank(v2);
        sum.attest(airdrop, _e64(d));
        sum.requireVerified(airdrop); // does not revert
    }

    // ═══════════════════════════════════════════════════════════════════
    // Feature 4: Merkle
    // ═══════════════════════════════════════════════════════════════════

    function test_merkle_verifyValid() public {
        bytes32 leaf = keccak256(abi.encode(airdrop, false));
        vm.prank(v1);
        sum.submitMerkleRoot(leaf);
        bytes32[] memory proof = new bytes32[](0);
        assertTrue(sum.verifyMerkleProof(airdrop, proof));
    }

    function test_merkle_rejectsInvalid() public {
        bytes32 leaf = keccak256(abi.encode(airdrop, false));
        vm.prank(v1);
        sum.submitMerkleRoot(leaf);
        bytes32[] memory proof = new bytes32[](0);
        assertFalse(sum.verifyMerkleProof(address(0xdead), proof));
    }

    // ═══════════════════════════════════════════════════════════════════
    // Access control
    // ═══════════════════════════════════════════════════════════════════

    function test_reverts_notVerifier_attest() public {
        bytes32 d = bytes32(uint256(0x01));
        vm.prank(nonV);
        vm.expectRevert(DrovisVerifiableSum.NotVerifier.selector);
        sum.attest(airdrop, _e64(d));
    }

    function test_reverts_notVerifier_reset() public {
        vm.prank(nonV);
        vm.expectRevert(DrovisVerifiableSum.NotVerifier.selector);
        sum.resetVerification(airdrop);
    }

    function test_reverts_notVerifier_merkleRoot() public {
        vm.prank(nonV);
        vm.expectRevert(DrovisVerifiableSum.NotVerifier.selector);
        sum.submitMerkleRoot(bytes32(0));
    }

    // ═══════════════════════════════════════════════════════════════════
    // Validation
    // ═══════════════════════════════════════════════════════════════════

    function test_submitAllocationSum_reverts_zeroAddress() public {
        euint64[] memory allocs = new euint64[](1);
        allocs[0] = _e64(bytes32(uint256(1)));
        vm.prank(v1);
        vm.expectRevert(DrovisVerifiableSum.ZeroAddress.selector);
        sum.submitAllocationSum(address(0), allocs, _e64(bytes32(0)));
    }

    function test_submitAllocationSum_reverts_emptyAllocs() public {
        euint64[] memory empty = new euint64[](0);
        vm.prank(v1);
        vm.expectRevert(DrovisVerifiableSum.EmptyAllocations.selector);
        sum.submitAllocationSum(airdrop, empty, _e64(bytes32(0)));
    }

    function test_submitAllocationSum_reverts_tooMany() public {
        uint256 n = sum.MAX_ALLOCATIONS() + 1;
        euint64[] memory allocs = new euint64[](n);
        vm.prank(v1);
        vm.expectRevert(DrovisVerifiableSum.TooManyAllocations.selector);
        sum.submitAllocationSum(airdrop, allocs, _e64(bytes32(0)));
    }

    // ═══════════════════════════════════════════════════════════════════
    // Admin
    // ═══════════════════════════════════════════════════════════════════

    function test_addVerifier() public {
        address nv = address(0x4000);
        vm.prank(v1);
        sum.addVerifier(nv);
        assertTrue(sum.isVerifier(nv));
    }

    function test_removeVerifier() public {
        vm.prank(v1);
        sum.removeVerifier(v3);
        assertFalse(sum.isVerifier(v3));
    }

    function test_removeVerifier_reverts_breaksThreshold() public {
        vm.prank(v1);
        sum.removeVerifier(v3);
        vm.prank(v1);
        vm.expectRevert(DrovisVerifiableSum.ThresholdExceedsVerifiers.selector);
        sum.removeVerifier(v2);
    }

    function test_setThreshold() public {
        vm.prank(v1);
        sum.setThreshold(3);
        assertEq(sum.threshold(), 3);
    }

    // ═══════════════════════════════════════════════════════════════════
    // View functions
    // ═══════════════════════════════════════════════════════════════════

    function test_isVerified_defaultFalse() public {
        assertFalse(sum.isVerified(airdrop));
    }

    function test_getVerification_defaults() public {
        (uint256 at, bool fin, uint256 c) = sum.getVerification(airdrop);
        assertEq(at, 0);
        assertFalse(fin);
        assertEq(c, 0);
    }

    // ═══════════════════════════════════════════════════════════════════
    // Helpers
    // ═══════════════════════════════════════════════════════════════════

    function _config() internal pure returns (CoprocessorConfig memory) {
        return CoprocessorConfig({
            ACLAddress: address(0x1111),
            CoprocessorAddress: address(0x2222),
            KMSVerifierAddress: address(0x3333)
        });
    }

    /// @dev Minimal euint64 wrapper. euint64 wraps bytes32, but the
    ///      contract's FHE operations would fail in a non-fhEVM env.
    ///      This helper casts bytes32 to euint64 for type compatibility
    ///      in tests that only exercise access control / state logic.
    function _e64(bytes32 v) internal pure returns (euint64) {
        return euint64.wrap(v);
    }
}

contract MockContract {}

/// @notice Minimal no-op ACL mock so FHE.allow() doesn't revert in tests.
contract MockACL {
    fallback() external {}
}
