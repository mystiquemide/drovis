# DrovisVerifiableSum V4 Re-Audit Report

**Contract:** DrovisVerifiableSum.sol (317 lines, Solidity ^0.8.27)
**Deployed:** 0xdA1Df3BBDEd9E9565C6A2BF8e291672456807Cb4 (Sepolia testnet)
**Deploy TX:** 0xafabd0e6018f4ab9ab1ba4f1531c7fc92b22662e7d0439955639f671aad68cd5
**Block:** 11106761
**Deployer:** 0x9f758be3ae3D985713964339E2f0bD783fC6015c (also sole verifier)
**Audit Date:** 2026-06-21

---

## 1. Bytecode Verification

| Check | Result |
|---|---|
| Source compiles (forge build) | PASS (Solc 0.8.27, 6 files, no errors) |
| Deployed bytecode == forge inspect deployedBytecode | MATCH (8224 hex chars each) |
| On-chain code present | Confirmed via cast code |

---

## 2. On-Chain State Confirmation

| Storage | Method | Expected | Actual | Status |
|---|---|---|---|---|
| MAX_ALLOCATIONS | cast call | 500 | 0x1f4 (500) | OK |
| threshold | cast call | 1 | 0x1 (1) | OK |
| isVerifier(0x9f75...) | cast call | true | 0x1 (true) | OK |
| verifiers[0] | cast call | 0x9f75... | 0x9f758be3ae3d985713964339e2f0bd783fc6015c | OK |
| merkleRoot | cast call | 0x0 | 0x0 | OK |
| isVerified(random) | cast call | false | 0x0 | OK |
| getVerification(random) | cast call | 0,false,0 | all zeros | OK |
| getDiscrepancy(random) | cast call | 0 | 0x0 | OK |
| getSum(random) | cast call | 0 | 0x0 | OK |

Constructor params (decoded from tx input):
- Verifiers: [0x9f758be3ae3d985713964339e2f0bd783fc6015c]
- Threshold: 1
- Coprocessor: ACL=0xf0ffdc93b7e186bc2f8cb3daa75d86d1930a433d, Coprocessor=0x92c920834ec8941d2c77d188936e1f7a6f49c127, KMSVerifier=0xbe0e383937d564d7ff0bc3b46c51f0bf8d5c311a

---

## 3. Previous Audit Issues: Verification

### M-1: submitAllocationSum reset attestationCount=1
**Status: RESOLVED**

V3 code directly set `v.attestationCount = 1` inside `submitAllocationSum`, overwriting any multi-verifier progress. V4 instead calls the shared `_recordAttestation(v, airdrop, discrepancy)` function at line 163, which unconditionally increments (`v.attestationCount++` at line 192). The attestation counter now tracks all unique verifiers correctly regardless of entry point.

### M-2: Unbounded FHE allocations loop
**Status: RESOLVED**

`MAX_ALLOCATIONS = 500` constant declared at line 17. Guard `if (allocations.length > MAX_ALLOCATIONS) revert TooManyAllocations();` at line 145. On-chain storage confirms value 500 (0x1f4). The loop at lines 149-151 is bounded by `allocations.length <= 500`.

### L-1: NotInitialized error never used
**Status: RESOLVED**

`NotInitialized` removed from error list. Replaced with `TooManyAllocations` at line 94. All errors in the contract are used:
- `NotVerifier` (line 87): used in modifier `onlyVerifier` (line 98) and `removeVerifier` (line 294)
- `AlreadyAttested` (line 88): used in `_recordAttestation` (line 189) and `addVerifier` (line 286)
- `ZeroAddress` (line 89): used in constructor (line 122), `submitAllocationSum` (line 142), `addVerifier` (line 285)
- `NotAContract` (line 90): used in `submitAllocationSum` (line 143)
- `ThresholdExceedsVerifiers` (line 91): used in constructor (lines 117, 119), `removeVerifier` (line 296), `setThreshold` (line 312)
- `EmptyAllocations` (line 92): used in `submitAllocationSum` (line 144)
- `NotFinalized` (line 93): used in `onlyWhenVerified` (line 104) and `requireVerified` (line 211)
- `TooManyAllocations` (line 94): used in `submitAllocationSum` (line 145)

### L-2: No events on verifier admin
**Status: RESOLVED**

Three new events added:
- `VerifierAdded(address indexed verifier)` at line 78, emitted in `addVerifier` at line 289
- `VerifierRemoved(address indexed verifier)` at line 81, emitted in `removeVerifier` at line 306
- `ThresholdUpdated(uint256 oldThreshold, uint256 newThreshold)` at line 84, emitted in `setThreshold` at line 315

### L-3: Merkle leaf abi.encodePacked
**Status: RESOLVED**

Leaf construction at lines 262-264 now uses `abi.encode(airdrop, verifications[airdrop].finalized)` for domain separation. The inner-node hashing at lines 269-270 correctly uses `abi.encodePacked` (standard for Merkle tree internal nodes where both inputs are fixed-size bytes32).

---

## 4. New Issues Found

### N-1 [MEDIUM]: resetVerification does not clear hasAttested mapping entries

**Location:** `resetVerification()` at line 278-281

**Description:**
The `delete verifications[airdrop]` statement (line 279) zeroes out scalar storage slots (`discrepancy`, `sum`, `verifiedAt`, `finalized`, `attestationCount`) but does NOT clear entries in the nested `hasAttested` mapping. This is a fundamental Solidity limitation: `delete` on a struct containing a mapping does not iterate over or clear the mapping keys because the EVM cannot enumerate them.

After a reset:
- `attestationCount` = 0 (correct)
- `finalized` = false (correct)
- `hasAttested[verifierX]` = true (STALE -- from previous attestation cycle)

**Impact:**
When a verifier who previously attested tries to attest again after the reset, `_recordAttestation` at line 189 will revert with `AlreadyAttested` because the stale mapping entry still exists. The `resetVerification` function's intended purpose (to allow re-verification from a clean state) is broken.

**Recommendation:**
Replace the simple `delete` with one of:
1. A version/epoch counter in the Verification struct, checked alongside `hasAttested`
2. Manual field-by-field reset (excluding the mapping) plus a separate epoch tracking mechanism
3. Accept the limitation and document that reset requires all verifiers to be unique across reset boundaries (or use fresh airdrop addresses)

---

## 5. Regression & Security Checks

### Reentrancy
- `_recordAttestation` makes no external calls to untrusted contracts
- `submitAllocationSum` calls `FHE.asEuint64`, `FHE.add`, `FHE.sub` -- these are read-only precompile calls
- No state is read after external calls in any function
- **Verdict: SAFE -- no reentrancy vector**

### Access Control
- All state-changing functions (`submitAllocationSum`, `attest`, `submitMerkleRoot`, `resetVerification`, `addVerifier`, `removeVerifier`, `setThreshold`) are gated by `onlyVerifier`
- `requireVerified` and `isVerified` are view functions, no access control needed
- `onlyWhenVerified` modifier correctly gates airdrop claim distribution
- **Verdict: CORRECT**

### Merkle Logic
- Leaf hash: `keccak256(abi.encode(airdrop, finalized))` -- domain-separated, resistant to second-preimage attacks where an internal node could masquerade as a leaf
- Internal nodes: `abi.encodePacked(sorted(a, b))` -- correct for fixed-size bytes32 inputs
- Sorting `computed < proof[i]` ensures consistent ordering
- **Verdict: CORRECT**

### Attestation Counting
- `_recordAttestation` shared between `submitAllocationSum` and `attest` ensures consistent counting
- `hasAttested[msg.sender]` prevents double-counting
- `attestationCount >= threshold` finalizes the verification
- First attestation's discrepancy is treated as authoritative (design choice, documented in comments)
- **Verdict: CORRECT**

### Airdrop Code Check (extcodesize)
- Line 143: `if (airdrop.code.length == 0) revert NotAContract();`
- Correctly uses EXTCODESIZE via `.code.length` (Solidity >=0.8.2)
- Does not exclude the contract's own address, but this is harmless
- **Verdict: CORRECT**

### removeVerifier Underflow
- Line 295: `if (verifiers.length - 1 < threshold)` -- cannot underflow because constructor requires >=1 verifier and the guard `verifiers.length - 1 < threshold` with `threshold >= 1` implies `verifiers.length >= 2`, so `verifiers.length - 1 >= 1`
- **Verdict: SAFE**

### addVerifier Error Semantics
- Line 286: `if (isVerifier[_verifier]) revert AlreadyAttested();`
- Minor: reuses `AlreadyAttested` error for verifier-already-exists check; semantically unrelated to attestation but functionally correct. Not a security issue.
- **Verdict: INFORMATIONAL (style nit)**

---

## 6. Final Verdict

| Category | Count |
|---|---|
| Previous issues RESOLVED | 5 of 5 |
| New MEDIUM issues | 1 (N-1: resetVerification mapping leak) |
| New HIGH/CRITICAL issues | 0 |
| Informational notes | 1 (addVerifier error reuse) |

**Overall assessment: The V4 contract correctly resolves all 5 issues from the previous audit. The single new finding (N-1) is medium severity and only affects the `resetVerification` admin workflow -- it does not compromise the core verification/attestation/finalization logic. The contract is safe to use in its current state, with the caveat that `resetVerification` will prevent previous verifiers from re-attesting.**
