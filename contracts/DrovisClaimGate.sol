// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {DrovisVerifiableSum} from "./DrovisVerifiableSum.sol";

/// @title DrovisClaimGate
/// @notice Minimal airdrop claim contract demonstrating the VerifiableSum live gate.
///         Recipients can only claim after the airdrop's allocation sum has been
///         verified by K-of-N threshold attestation.
/// @dev This is a reference implementation for the hackathon demo. Production
///      airdrops would integrate the gate directly into their own contracts.
contract DrovisClaimGate {
    // ── Immutables ──────────────────────────────────────────────────────
    DrovisVerifiableSum public immutable verifiableSum;
    IERC20 public immutable token;
    address public immutable admin;

    // ── State ───────────────────────────────────────────────────────────
    /// @notice Per-recipient allocation amount (plaintext, set by admin).
    mapping(address => uint256) public allocations;

    /// @notice Tracks whether a recipient has already claimed.
    mapping(address => bool) public claimed;

    // ── Events ──────────────────────────────────────────────────────────
    event AllocationSet(address indexed recipient, uint256 amount);
    event Claimed(address indexed recipient, uint256 amount);

    // ── Errors ──────────────────────────────────────────────────────────
    error NotAdmin();
    error NotFinalized();
    error AlreadyClaimed();
    error NoAllocation();

    // ── Modifiers ───────────────────────────────────────────────────────
    modifier onlyAdmin() {
        if (msg.sender != admin) revert NotAdmin();
        _;
    }

    /// @notice Gate modifier — reverts until the VerifiableSum contract
    ///         has finalized verification for this contract's allocations.
    modifier onlyWhenVerified() {
        if (!verifiableSum.isVerified(address(this))) revert NotFinalized();
        _;
    }

    // ── Constructor ─────────────────────────────────────────────────────
    /// @param _verifiableSum  Address of the DrovisVerifiableSum contract.
    /// @param _token          ERC-20 token to distribute.
    constructor(address _verifiableSum, address _token) {
        verifiableSum = DrovisVerifiableSum(_verifiableSum);
        token = IERC20(_token);
        admin = msg.sender;
    }

    // ── Admin ───────────────────────────────────────────────────────────
    /// @notice Set or update a recipient's allocation.
    function setAllocation(
        address recipient,
        uint256 amount
    ) external onlyAdmin {
        allocations[recipient] = amount;
        emit AllocationSet(recipient, amount);
    }

    /// @notice Batch-set recipient allocations.
    function setAllocations(
        address[] calldata recipients,
        uint256[] calldata amounts
    ) external onlyAdmin {
        for (uint256 i = 0; i < recipients.length; i++) {
            allocations[recipients[i]] = amounts[i];
            emit AllocationSet(recipients[i], amounts[i]);
        }
    }

    // ── Claim (gated) ───────────────────────────────────────────────────
    /// @notice Claim allocated tokens. Reverts if the VerifiableSum contract
    ///         has not finalized verification for this airdrop.
    function claim() external onlyWhenVerified {
        if (claimed[msg.sender]) revert AlreadyClaimed();

        uint256 amount = allocations[msg.sender];
        if (amount == 0) revert NoAllocation();

        claimed[msg.sender] = true;
        token.transfer(msg.sender, amount);

        emit Claimed(msg.sender, amount);
    }
}
