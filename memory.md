# Drovis — Project Memory

> **Last updated:** 2026-06-21 07:03 UTC
> **Status:** Backend READY · Frontend pending
> **Hackathon:** Zama fhEVM (Sepolia testnet, chainId 11155111)
> **Repo:** `/root/drovis-repo`

---

## 1. Project Identity

| Field | Value |
|-------|-------|
| Name | Drovis |
| Tagline | Confidential token distribution with homomorphic sum verification |
| Stack | Solidity 0.8.27 (Foundry) + Next.js 14 + viem + wagmi |
| FHE lib | `fhevm/lib/FHE.sol` v0.11.1 (vendored in `lib/fhevm/`) |
| Chain | Sepolia testnet (chainId 11155111) |
| Deployer | `0x9f758be3ae3D985713964339E2f0bD783fC6015c` |
| Git | `main` branch |
| Commit author | Must be set to MystiqueMide before any commit |

---

## 2. Architecture

```
Creator ──> Deploy Airdrop (TokenOps factory)
                │
                │ encrypt amount per recipient (FHE)
                ▼
Verifier ──> submitAllocationSum(airdrop, encrypted[], total)
                │
                │ FHE.add loop → FHE.sub → encrypted discrepancy
                │ FHE.allow(discrepancy, verifier) — grants decrypt rights
                │
        ┌───────┴───────┐
        │ K-of-N attest │  ← multiple verifiers
        └───────┬───────┘
                │
                ▼
        [finalized = true]
                │
                ▼
Recipient ──> claim()   ← gated by DrovisClaimGate.onlyWhenVerified
                │
                ▼
              tokens
```

**Two contracts:**
1. `DrovisVerifiableSum` — FHE verification + attestation + Merkle (342 lines)
2. `DrovisClaimGate` — ERC20 claim contract gated behind VerifiableSum (93 lines)

---

## 3. Contract Evolution

### V1 — Initial (0x136D51cD045A838b81862c31294E459B9836D00A)
- **What:** Basic verifiable sum contract — stores boolean `valid` from off-chain FHE computation
- **Audit:** 19 issues (3 CRITICAL, 6 HIGH, 6 MEDIUM, 4 LOW)

### V2 — Fix Round (0xc4aF8c869b37c7772Ee7aD65b325517fD1Ab3D96)
- **What:** Fixed all 19 audit issues. Added `onlyVerifier`, `resetVerification()`, removed overwrite gate, address validation, `verifiedAt` mapping
- **Changes from V1:**
  - Added `onlyVerifier` modifier for access control
  - Added `resetVerification()` function
  - Removed overwrite gate (allow re-verification after reset)
  - Added `ZeroAddress` validation
  - Added `verifiedAt` block number tracking
- **Audit:** All 19 issues RESOLVED

### V3 — Feature Expansion (0x791D26F580E83696319Fe8A4aBa3e95A3a449539)
- **What:** Added 5 hackathon features from Claude brainstorm:
  1. On-chain FHE homomorphic sum (`FHE.add` loop over `euint64[]`)
  2. Encrypted discrepancy (`FHE.sub`, stores `euint64` not just `bool`)
  3. Live claim gate (`onlyWhenVerified` modifier + `requireVerified()`)
  4. Merkle batch verification (`submitMerkleRoot` + `verifyMerkleProof`)
  5. K-of-N multi-verifier threshold attestation
- **Audit:** 5 issues found
  - M-1: `submitAllocationSum` resets `attestationCount=1`, destroying prior attestations
  - M-2: Unbounded FHE loop (no gas limit)
  - L-1: Dead `NotInitialized` error
  - L-2: No events on admin functions
  - L-3: Merkle uses `abi.encodePacked` (second-preimage risk)

### V4 — Fix Round (0xdA1Df3BBDEd9E9565C6A2BF8e291672456807Cb4)
- **What:** Fixed all 5 V3 issues + added constant ceiling
  - Shared `_recordAttestation()` internal function (fixes M-1)
  - Added `MAX_ALLOCATIONS = 500` constant (fixes M-2)
  - Removed dead `NotInitialized` error (fixes L-1)
  - Added 3 admin events: `VerifierAdded`, `VerifierRemoved`, `ThresholdUpdated` (fixes L-2)
  - Changed Merkle leaf to `abi.encode` (fixes L-3)
- **Audit:** All 5 RESOLVED. 1 new issue found:
  - N-1 (MEDIUM): `resetVerification` can't clear nested `hasAttested` mappings — Solidity `delete struct` limitation. After reset, old verifiers permanently locked out with `AlreadyAttested`

### V5 — Epoch Reset (0xC467f95C05FE64d408A06B60A017fcCf4Ace235a)
- **What:** Fixed N-1 with epoch-based tracking
  - `hasAttested` changed from `mapping(address => bool)` to `mapping(address => uint256)` storing epoch
  - `verificationEpoch` field added to struct (starts at 1, increments on reset)
  - `_recordAttestation` checks `hasAttested[msg.sender] == verificationEpoch`
  - `resetVerification` does `delete struct` then sets `verificationEpoch = nextEpoch`
  - Stale entries from prior epochs never match current epoch — harmless
- **Audit:** N-1 RESOLVED. Bytecode match verified. Zero issues. 23 Foundry tests added, all pass.

### V6 — Gateway Decryption (0x6a685c57a09380B79C8467337d18e7442Ee07Df3) ← CURRENT
- **What:** Added `FHE.allow()` calls so verifiers can decrypt ciphertexts via Zama Gateway
  - `submitAllocationSum()`: Added `FHE.allow(v.discrepancy, msg.sender)` + `FHE.allow(v.sum, msg.sender)`
  - `attest()`: Added `FHE.allow(v.discrepancy, msg.sender)`
  - All `FHE.allow()` calls placed AFTER `_recordAttestation()` completes
- **Contract size:** 342 lines (12 lines added from V5)
- **Audit:** No regressions. Gateway decrypt path exists at contract level. Frontend wiring needed for "live demo" demonstration.
- **Trust model** documented in NatSpec and README

---

## 4. Current Deployed State

| Field | Value |
|-------|-------|
| Contract | `0x6a685c57a09380B79C8467337d18e7442Ee07Df3` (V6, Sepolia) |
| Bytecode verified | ✅ Match between `forge inspect deployedBytecode` and `cast code` |
| MAX_ALLOCATIONS | 500 |
| threshold | 1 |
| verifiers[0] | `0x9f758be3ae3D985713964339E2f0bD783fC6015c` |
| merkleRoot | `0x0000...0000` (unset) |
| Config set in `.env.local` | `NEXT_PUBLIC_VERIFIABLE_SUM_ADDRESS=0x6a685c57a09380B79C8467337d18e7442Ee07Df3` |

---

## 5. Complete Audit History

| Round | Version | Address | Issues Found | Verdict |
|-------|---------|---------|-------------|---------|
| 1 | V1 | `0x136D...D00A` | 3 CRITICAL, 6 HIGH, 6 MED, 4 LOW | NEEDS FIXES |
| 2 | V2 | `0xc4aF...3D96` | 0 | RESOLVED |
| 3 | V3 | `0x791D...9539` | M-1, M-2, L-1, L-2, L-3 | NEEDS FIXES |
| 4 | V4 | `0xdA1D...7Cb4` | N-1 (MED) — reset mapping leak | NEEDS FIXES |
| 5 | V5 | `0xC467...235a` | 0 | CLEAN |
| 6 | V5 + tests | (same) | 2 gaps: #1 (FHE depth), #2 (Gateway) | SOLID DEMO |
| 7 | V5 + ClaimGate | (same) | Gaps #4 (docs), #5 (gate) closed | SOLID DEMO |
| 8 | V6 | `0x6a68...Df3` | Gateway decryption at contract level | SOLID → READY |
| 9 | V6 backend-only | (same) | Gaps #1-5, #7 resolved. #6 (demo script) open | READY |

### Detailed Findings by Round

#### V1 Audit (19 issues)
- **3 CRITICAL:** Missing access control, no reset mechanism, permissionless submissions
- **6 HIGH:** Overwrite asymmetry, missing address validation, no timestamp, no events, etc.
- **6 MEDIUM:** Dead code, inconsistent naming, etc.
- **4 LOW:** NatSpec gaps, etc.

#### V3 Audit (5 issues)
- **M-1 (MED):** `submitAllocationSum` resets `attestationCount=1`, destroying prior verifier attestations. Fix: shared `_recordAttestation()` function
- **M-2 (MED):** Unbounded FHE loop — no gas limit on allocations array. Fix: `MAX_ALLOCATIONS = 500`
- **L-1 (LOW):** Dead `NotInitialized` error (removed)
- **L-2 (LOW):** No events on admin functions. Fix: Added `VerifierAdded`, `VerifierRemoved`, `ThresholdUpdated`
- **L-3 (LOW):** Merkle uses `abi.encodePacked` vulnerable to second-preimage. Fix: `abi.encode`

#### V4 Audit (1 new issue)
- **N-1 (MED):** `resetVerification` can't clear nested mappings. Solidity's `delete struct` clears scalars but NOT nested `mapping(address => bool) hasAttested`. After reset, old verifiers get `AlreadyAttested` permanently. Fix: epoch-based tracking in V5

#### V5 Audit (clean)
- N-1 RESOLVED: Epoch-based tracking. `hasAttested` stores `uint256` epoch. `resetVerification` increments epoch. Old entries become harmless.
- Two INFO notes: any verifier can reset (by design), stale mapping entries accumulate in storage (acceptable for demo)

---

## 6. Seven-Point Gap Tracker (Final State)

| # | Gap | Severity | Status |
|---|-----|----------|--------|
| 1 | FHE depth | MED | 🟡 Sum loop + encrypted discrepancy + epoch reset. Competent, not deeply impressive. No `FHE.lt`/`FHE.gt`/`FHE.select`/encrypted branching |
| 2 | Gateway decryption | HIGH | ✅ V6: `FHE.allow()` + `fhe-decrypt.ts`. **Frontend wiring needed for "Impressive" tier** |
| 3 | Test quality | HIGH | ✅ 23 Foundry tests, all pass. Mock ACL+Coprocessor+KMSVerifier via `vm.etch`. Live FHE integration tests missing (bonus) |
| 4 | Documentation | MED | ✅ README accurate, architecture diagram, demo flow, trust model |
| 5 | Live gate demo | MED | ✅ `DrovisClaimGate.sol` compiles, uses `onlyWhenVerified` modifier |
| 6 | Demo narrative | MED | 🟡 Building blocks exist. No single end-to-end script (`scripts/demo-drovis.ts` not written) |
| 7 | Input trust assumption | LOW | ✅ Documented in contract NatSpec + README "Trust model" section |

---

## 7. Test Suite

**File:** `/root/drovis-repo/test/DrovisVerifiableSum.t.sol` (281 lines)

### Test Coverage (23 tests, all PASS)

| Category | Count | Tests |
|----------|-------|-------|
| Constructor validation | 3 | `test_constructor`, `test_constructor_revertsEmpty`, `test_constructor_revertsThresholdZero` |
| Attestation + epoch reset | 4 | `test_attest_doubleAttest_reverts`, `test_attest_afterReset_allowsReattest`, `test_attest_thresholdMet`, `test_attest_multipleResets` |
| Live claim gate | 2 | `test_requireVerified_reverts_notFinalized`, `test_requireVerified_passes_finalized` |
| Merkle | 2 | `test_merkle_verifyValid`, `test_merkle_rejectsInvalid` |
| Access control | 3 | `test_reverts_notVerifier_attest`, `test_reverts_notVerifier_reset`, `test_reverts_notVerifier_merkleRoot` |
| Input validation | 3 | `test_submitAllocationSum_reverts_zeroAddress`, `test_submitAllocationSum_reverts_emptyAllocs`, `test_submitAllocationSum_reverts_tooMany` |
| Admin | 4 | `test_addVerifier`, `test_removeVerifier`, `test_removeVerifier_reverts_breaksThreshold`, `test_setThreshold` |
| View functions | 2 | `test_isVerified_defaultFalse`, `test_getVerification_defaults` |

### Test Infrastructure
- **Mock ACL:** `MockACL` contract with empty `fallback()` — deployed via `vm.etch` at `0x1111`, `0x2222`, `0x3333`
- **Mock contract:** `MockContract` (empty) — used as `airdrop` address in tests
- **Helper:** `_e64(bytes32)` — wraps `bytes32` into `euint64` for type compatibility
- **Test values:** Use **non-zero** `bytes32` values (e.g., `bytes32(uint256(0x01))`) — zero values trigger `isInitialized` check in `FHE.allow()`, which calls `asEuint64(0)` → `trivialEncrypt` → Coprocessor, breaking mock
- **Execution:** ~3ms CPU time, `forge test -vv --no-auto-detect`
- **Gap:** No live FHE integration tests. `test-fhe-live.mjs` targets stale V3 address

### Running Tests
```bash
cd /root/drovis-repo
forge test -vv --no-auto-detect          # verbose
forge test --mt <test_name> -vvvv        # single test, max verbosity
```

---

## 8. Frontend Components

### Contract Interaction Library
**File:** `src/lib/verifiable-sum.ts` (388 lines)
- Full viem client with typed ABI
- Exports: `submitAllocationSum`, `attestVerification`, `submitMerkleRoot`, `verifyMerkleProof`, `resetVerification`, `getVerificationStatus`, `isVerified`, `getDiscrepancy`, `getSum`

### Gateway Decryption Library
**File:** `src/lib/fhe-decrypt.ts` (133 lines)
- `decryptDiscrepancy(handle, contractAddress, walletClient, walletProvider)` → `Promise<DecryptResult>`
- Flow: `createInstance` → `generateKeypair` → `createEIP712` → `signTypedData` → `reencrypt` → decrypted bigint
- `formatDiscrepancy(value)` — returns `{ label, isMatch }` ("✅ Sum matches funded total" when value === 0)
- Uses dynamic import `fhevmjs/web` (WASM, browser-only)
- Config: KMS `0xbE0E3839...`, ACL `0xf0Ffdc93...`, Gateway `https://gateway.sepolia.zama.ai`
- **NOT wired to any UI component yet** — dead code at module level, frontend agent's task

### API Route
**File:** `src/app/api/verify-sum/route.ts` (200 lines)
- `POST /api/verify-sum` — submits allocation sum for verification
- `GET /api/verify-sum?airdrop=<address>` — reads verification status

### Pages
| Route | File | Status |
|-------|------|--------|
| `/create` | `src/app/create/page.tsx` | Complete. Airdrop create + verify flow |
| `/claim/[address]` | `src/app/claim/[address]/page.tsx` | Complete. Claim with encrypted params |
| `/dashboard` | `src/app/dashboard/page.tsx` | Complete. Campaign listing |
| `/campaign/[address]` | `src/app/campaign/[address]/page.tsx` | Complete. Campaign detail |
| `/` | `src/app/page.tsx` | Landing page |

### Build
```bash
npx next build   # 10 routes, clean compile
```

---

## 9. Key Files

| File | Purpose |
|------|---------|
| `contracts/DrovisVerifiableSum.sol` | V6 core contract (342 lines). FHE verification, attestation, Merkle, Gateway decrypt |
| `contracts/DrovisClaimGate.sol` | Demo claim contract (93 lines). ERC20 claim gated behind VerifiableSum |
| `contracts/README.md` | Full contract docs: architecture, demo flow, deploy, privacy, trust model |
| `test/DrovisVerifiableSum.t.sol` | 23 Foundry tests (281 lines) |
| `test/test-fhe-live.mjs` | ⚠️ Stale — targets V3 `0x791D...`, wrong ABI |
| `src/lib/verifiable-sum.ts` | viem contract client (388 lines) |
| `src/lib/fhe-decrypt.ts` | Gateway reencrypt utility (133 lines) — **not wired to UI** |
| `src/app/api/verify-sum/route.ts` | API endpoints (200 lines) |
| `scripts/fund-airdrop.ts` | Pre-scripter: TokenOps factory deploy + fund + sign |
| `scripts/audit-check.ts` | On-chain state reader |
| `foundry.toml` | Forge config: solc 0.8.27, fhevm remappings |
| `.env.local` | Credentials: NEXT_PUBLIC_VERIFIABLE_SUM_ADDRESS, NEXT_PUBLIC_SEPOLIA_RPC_URL, PRIVATE_KEY |

---

## 10. Environment / Config

### `.env.local` (key vars)
```
NEXT_PUBLIC_VERIFIABLE_SUM_ADDRESS=0x6a685c57a09380B79C8467337d18e7442Ee07Df3
NEXT_PUBLIC_SEPOLIA_RPC_URL=<sepolia rpc>
PRIVATE_KEY=<redacted>
```

### Foundry Remappings (`foundry.toml`)
```toml
solc = "0.8.27"
evm_version = "cancun"
libs = ["lib"]
remappings = [
    "@fhevm/host-contracts/=lib/forge-fhevm/src/fhevm-host/",
    "@fhevm/solidity/=lib/forge-fhevm/dependencies/@fhevm-solidity-0.11.1/",
    "fhevm/=lib/fhevm/library-solidity/",
    "encrypted-types/=lib/encrypted-types/",
    "forge-fhevm/=lib/forge-fhevm/src/",
    "@openzeppelin/contracts/=lib/forge-fhevm/dependencies/@openzeppelin-contracts-5.1.0/",
    "forge-std/=lib/forge-std/src/"
]
```

### NPM Dependencies (key)
```
fhevmjs: ^0.6.2
@zama-fhe/sdk: ^3.0.0
@tokenops/sdk: (fhe-airdrop factory + encryption + signing)
viem + wagmi (web3)
```

---

## 11. Addresses Reference

### Sepolia Deployments (all DrovisVerifiableSum versions)
| Version | Address | Status |
|---------|---------|--------|
| V1 | `0x136D51cD045A838b81862c31294E459B9836D00A` | Retired |
| V2 | `0xc4aF8c869b37c7772Ee7aD65b325517fD1Ab3D96` | Retired |
| V3 | `0x791D26F580E83696319Fe8A4aBa3e95A3a449539` | Retired |
| V4 | `0xdA1Df3BBDEd9E9565C6A2BF8e291672456807Cb4` | Retired |
| V5 | `0xC467f95C05FE64d408A06B60A017fcCf4Ace235a` | Retired |
| V6 | `0x6a685c57a09380B79C8467337d18e7442Ee07Df3` | **ACTIVE** |

### Zama fhEVM Coprocessor Addresses (Sepolia)
| Contract | Address |
|----------|---------|
| ACL | `0xf0Ffdc93b7E186bC2f8CB3dAA75D86d1930A433D` |
| Coprocessor (FHEVMExecutor) | `0x92C920834Ec8941d2C77D188936E1f7A6f49c127` |
| KMSVerifier | `0xbE0E383937d564D7FF0BC3b46c51f0bF8d5C311A` |

### Gateway
| Resource | URL |
|----------|-----|
| Gateway (Sepolia) | `https://gateway.sepolia.zama.ai` |
| ⚠️ DNS | NXDOMAIN from VPS — only reachable from browser via CDN/WebAssembly |

### Key EOA
| Role | Address |
|------|---------|
| Deployer / Verifier | `0x9f758be3ae3D985713964339E2f0bD783fC6015c` |
| Chain ID | 11155111 (Sepolia) |

---

## 12. Remaining Work (for Frontend Agent)

### Critical
- [ ] **Wire `fhe-decrypt.ts` into a UI component** — campaign detail page or verification panel. Show "Encrypted → click to reveal → ✅ Sum matches" flow. This is the Gateway "money shot" that hits Impressive tier.
- [ ] **Update `.env.local` with V6 address** if not already done (currently set to `0x6a685...`)

### High Priority
- [ ] **Update `contracts/README.md`** to reference V6 address `0x6a685...` (currently still shows V5 `0xC467...`)
- [ ] **Write `scripts/demo-drovis.ts`** — end-to-end script: deploy ClaimGate → set allocations → fund → submitAllocationSum → attest → claim. Uses Drovis contracts, not TokenOps SDK alone.

### Medium Priority
- [ ] **Fix or delete `test/test-fhe-live.mjs`** — targets V3 address `0x791D...`, wrong ABI
- [ ] **Write live FHE integration tests** — encrypt real euint64 values via Zama relayer, call contract, verify on-chain state
- [ ] **Add `ClaimGate` tests** — Foundry tests for: constructor, setAllocation, claim reverts not-verified, claim passes after verification

### Low Priority
- [ ] **Gas profiling** — what does 500 FHE.add operations cost on Sepolia?
- [ ] **Consider `SafeERC20`** for ClaimGate (currently unchecked ERC20 `transfer`)
- [ ] **Add array length validation** to ClaimGate `setAllocations()` (recipients vs amounts mismatch guard)

---

## 13. Build Commands

```bash
# Solidity
cd /root/drovis-repo
forge build --no-auto-detect
forge test -vv --no-auto-detect
forge test --mt <TestName> -vvvv --no-auto-detect

# Deploy (V6+ coprocessor constructor)
export $(grep -v '^#' .env.local | xargs)
BYTECODE=$(forge inspect contracts/DrovisVerifiableSum.sol:DrovisVerifiableSum bytecode)
ARGS=$(cast abi-encode \
  "constructor(address[],uint256,(address,address,address))" \
  "[0x9f758be3ae3D985713964339E2f0bD783fC6015c]" \
  "1" \
  "(0xf0Ffdc93b7E186bC2f8CB3dAA75D86d1930A433D,0x92C920834Ec8941d2C77D188936E1f7A6f49c127,0xbE0E383937d564D7FF0BC3b46c51f0bF8d5C311A)")
cast send --rpc-url "$NEXT_PUBLIC_SEPOLIA_RPC_URL" \
  --private-key "$PRIVATE_KEY" \
  --create "$BYTECODE" "$ARGS"

# Bytecode verification
ONCHAIN=$(cast code <address> --rpc-url "$RPC")
LOCAL=$(forge inspect contracts/DrovisVerifiableSum.sol:DrovisVerifiableSum deployedBytecode)
[ "$ONCHAIN" = "$LOCAL" ] && echo "MATCH" || echo "MISMATCH"

# Next.js
npx next build
npx next dev
```

---

## 14. Pitfalls & Gotchas

### Solidity
- **`delete struct` doesn't clear nested mappings** — use epoch-based tracking instead. V5's `verificationEpoch` pattern is reusable for any struct-with-mapping that needs reset.
- **`FHE.allow()` calls `isInitialized()`** — if value is zero, it calls `asEuint64(0)` → `trivialEncrypt` → Coprocessor. In tests, use non-zero `euint64` values.
- **`forge create --constructor-args` fails with struct args** — use `cast abi-encode` + `cast send --create` instead.
- **`encrypted-types` must wrap `bytes32`, not `uint256`** — FHE precompiles use `bytes32` throughout.
- **Foundry auto-discovers remappings from `lib/`** — auto-generated remappings take precedence over `foundry.toml`. Place files at auto-discovered paths.

### Frontend
- **`fhevmjs/web` is browser-only (WASM)** — dynamic import only. Won't work in Node.js or VPS.
- **Zama Gateway is NXDOMAIN from VPS** — FHE encryption/decryption only works from browser via CDN.
- **API response field renames break frontend silently** — V3→V4 `{ verified }` → `{ finalized }` broke `create/page.tsx:519`. Always grep all `.tsx` pages for API field names after changing response shape.

### Deployment
- **`forge create` constructor arg count bug** — use `cast send --create` for contracts with constructor args
- **Bytecode must be verified after every deploy** — compare `forge inspect deployedBytecode` with `cast code`
- **Update `.env.local` after every deploy** — `NEXT_PUBLIC_VERIFIABLE_SUM_ADDRESS`

### Audit Cycle
- **Always re-deploy after fixes** — each round gets a new contract address
- **Always re-verify bytecode** — on-chain code must match local compilation
- **Send to Claude for EVERY round** — don't self-audit
- **The 7-point gap tracker** is in `hackathon-master` skill: `references/zama-fhevm-gap-tracker.md`
