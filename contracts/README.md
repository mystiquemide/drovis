# Drovis Smart Contracts

Custom Solidity contracts for the Drovis confidential token distribution
platform, built on **Zama fhEVM** (Sepolia testnet, chainId 11155111).

---

## DrovisVerifiableSum.sol

Verifies that the homomorphic sum of every encrypted allocation inside an
airdrop equals the total funded amount -- without ever decrypting individual
allocations. Supports K-of-N multi-verifier threshold attestation with
epoch-based reset, Merkle batch verification, and a live claim gate for
downstream airdrop contracts.

| Feature          | Detail                                          |
| ---------------- | ----------------------------------------------- |
| Solidity version | `^0.8.27`                                       |
| FHE library      | `fhevm/lib/FHE.sol` (v0.11.1)                  |
| Key functions    | `submitAllocationSum()`, `attest()`, `requireVerified()` |
| Contract size    | 330 lines                                       |
| Tests            | 23 Foundry tests (all pass)                     |

### Deploy

```bash
forge create --rpc-url $SEPOLIA_RPC \
  --private-key $PRIVATE_KEY \
  contracts/DrovisVerifiableSum.sol:DrovisVerifiableSum \
  --constructor-args \
    '["0x9f758be3ae3D985713964339E2f0bD783fC6015c"]' \
    1 \
    '["0xf0Ffdc93b7E186bC2f8CB3dAA75D86d1930A433D","0x92C920834Ec8941d2C77D188936E1f7A6f49c127","0xbE0E383937d564D7FF0BC3b46c51f0bF8d5C311A"]'
```

**Deployed address (Sepolia):** `0xC467f95C05FE64d408A06B60A017fcCf4Ace235a`

After deployment, set the address in your `.env.local`:

```
NEXT_PUBLIC_VERIFIABLE_SUM_ADDRESS=0xC467f95C05FE64d408A06B60A017fcCf4Ace235a
```

### Usage

#### `submitAllocationSum(airdrop, allocations, totalFunded)`

Verifier submits encrypted allocation handles (`euint64[]`) and the expected
total (`euint64`). The contract homomorphically sums all allocations via
`FHE.add` in a loop, computes the encrypted discrepancy (`FHE.sub`), and
records an attestation. When K-of-N verifiers have attested, the verification
is finalized.

#### `attest(airdrop, discrepancy)`

Verifier independently attests to an off-chain FHE computation result.
Multiple verifiers can attest; the first attestation's discrepancy is
accepted as authoritative.

#### `requireVerified(airdrop)`

Called by airdrop contracts before releasing claimable funds. Reverts with
`NotFinalized` until threshold attestations are reached.

#### `onlyWhenVerified(airdrop)` modifier

Drop-in modifier for airdrop contracts to gate claims behind verification:

```solidity
function claim() external onlyWhenVerified(address(this)) {
    // release funds
}
```

See `DrovisClaimGate.sol` for a working example.

### Architecture

```
Creator ──> Deploy Airdrop (TokenOps factory)
                │
                │ encrypt amount per recipient (FHE)
                ▼
Verifier ──> submitAllocationSum(airdrop, encrypted[], total)
                │
                │ FHE.add loop → FHE.sub → encrypted discrepancy
                │
        ┌───────┴───────┐
        │ K-of-N attest │  ← multiple verifiers
        └───────┬───────┘
                │
                ▼
        [finalized = true]
                │
                ▼
Recipient ──> claim()   ← gated by onlyWhenVerified
                │
                ▼
              tokens
```

### Privacy guarantee

Allocation amounts and the homomorphic sum remain encrypted on-chain at all
times. The encrypted discrepancy (`euint64`) is stored on-chain so downstream
protocols can reason about misallocation magnitude without decrypting
individual allocations. Verifier attestations are cleartext (who attested,
when), but the underlying ciphertexts are never exposed.

### Trust model

Verifiers are trusted to submit honestly encrypted inputs. The contract
verifies that `FHE.sum(allocations) - totalFunded == 0` homomorphically, but
cannot prove that the encrypted allocation handles correspond to the actual
plaintext amounts distributed to recipients. This is acceptable because
verifiers are authorized by the airdrop creator. In production, this could be
strengthened with zk-proofs or FHE-based input attestation.

---

## DrovisClaimGate.sol

Minimal airdrop claim contract demonstrating the VerifiableSum live gate.
Recipients can only claim after the airdrop's allocation sum has been
verified by K-of-N threshold attestation.

| Feature          | Detail                                          |
| ---------------- | ----------------------------------------------- |
| Solidity version | `^0.8.27`                                       |
| Dependencies     | `@openzeppelin/contracts` (IERC20), `DrovisVerifiableSum` |
| Key functions    | `setAllocation()`, `claim()`                    |

### Demo flow

```
1. Deploy DrovisVerifiableSum (1 verifier, threshold 1)
2. Deploy DrovisClaimGate(verifiableSum, token)
3. Admin calls setAllocation(recipient, amount)
4. Transfer tokens to ClaimGate
5. submitAllocationSum(claimGate, encrypted[], total)   ← verifier attestation
6. Recipient calls claim()                              ← onlyWhenVerified gate passes
7. Tokens transferred
```

Attempting `claim()` before step 5 reverts with `NotFinalized`.
