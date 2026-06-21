# TRD.md — Drovis Technical Requirements (Revised)

**Updated by:** Master Forge Phase 2
**Date:** 2026-06-20
**Major change:** No custom contracts. TokenOps SDK provides the entire contract layer.

---

## 1. Technology Stack

| Layer | Technology | Version | Why |
|---|---|---|---|
| **Frontend** | Next.js 16 (App Router) | 16.x | Standard for Web3 dApps |
| **Language** | TypeScript | strict | — |
| **Airdrop SDK** | @tokenops/sdk | ^1.0.0 | Pre-deployed factory + hooks |
| **FHE SDK** | @zama-fhe/sdk | ^3.0.0 | Required by TokenOps |
| **FHE React** | @zama-fhe/react-sdk | ^3.0.0 | React hooks for encryption |
| **Web3 Core** | viem | ^2.47 | Required by TokenOps + wagmi |
| **Web3 Hooks** | wagmi | ^2 | Wallet + chain hooks |
| **Wallet UI** | @rainbow-me/rainbowkit | ^2 | Connect button + modal |
| **State** | @tanstack/react-query | ^5 | Async state, caching |
| **Styling** | Tailwind CSS | v4 | Utility-first |
| **Runtime** | Node.js | ≥ 22 | Required by @zama-fhe/sdk |
| **Package Manager** | pnpm | latest | — |

---

## 2. No Custom Contracts

TokenOps SDK provides everything:
- `ConfidentialAirdropFactory` — pre-deployed on Sepolia. Creates airdrop clones.
- `ConfidentialAirdrop` — per-campaign contract. Encrypted allocations, EIP-712 claims.
- `DisperseConfidential` — singleton on Sepolia + mainnet. Alternative flow.

**No `contracts/` directory. No Hardhat. No Solidity files.**

---

## 3. Frontend Routes

| Route | Page | Description |
|---|---|---|
| `/` | LandingPage | Hero + How It Works + CTA |
| `/create` | CreateAirdrop | 3-step wizard |
| `/claim/[address]` | ClaimFlow | Recipient claim page |
| `/dashboard` | Dashboard | Founder's campaign list |
| `/campaign/[address]` | CampaignDetail | Expanded stats |

---

## 4. Provider Abstraction

```typescript
// lib/providers/types.ts
interface AirdropProvider {
  createAirdrop(params: CreateAirdropParams): Promise<CreateAirdropResult>;
  fundAirdrop(params: FundAirdropParams): Promise<Hash>;
  getAirdropStatus(airdrop: Address, user: Address): Promise<AirdropStatus>;
  claimAirdrop(params: ClaimParams): Promise<Hash>;
  decryptAllocation(airdrop: Address, user: Address): Promise<bigint>;
}
```

Two implementations:
1. **`MockAirdropProvider`** — deterministic fake data. Used during UI development.
2. **`TokenOpsAirdropProvider`** — wraps `@tokenops/sdk/fhe-airdrop`. Used on Sepolia.

Switch via `NEXT_PUBLIC_MOCK_MODE=true`.

---

## 5. FHE Encryption Flow (via TokenOps SDK)

TokenOps SDK handles encryption internally. Our code calls SDK functions; SDK calls Zama RelayerNode.

```typescript
// The SDK encapsulates:
// 1. RelayerNode initialization (Zama Sepolia config)
// 2. createEncryptedInput() per recipient
// 3. input.encrypt() to produce ciphertext handles
// 4. Submit encrypted handles with fundAirdrop() transaction
```

We only need to:
- Provide `walletClient` + `publicClient` (viem)
- Provide RelayerNode instance
- Call SDK functions with plaintext amounts (SDK encrypts)

---

## 6. EIP-712 Decryption Flow (via TokenOps SDK)

```typescript
// 1. User requests decryption
// 2. SDK triggers EIP-712 typed data signature via wallet
// 3. Wallet prompts user to sign
// 4. SDK sends signature to Zama Gateway
// 5. Gateway verifies signature + reencrypts ciphertext
// 6. SDK returns plaintext to frontend
// 7. Frontend displays decrypted amount
```

Built into `@tokenops/sdk/fhe-airdrop/react` hooks.

---

## 7. Environment Variables

```env
# WalletConnect (required for RainbowKit)
NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID=

# Sepolia RPC
NEXT_PUBLIC_SEPOLIA_RPC_URL=

# Zama Sepolia endpoints (may be defaults in SDK, verify)
NEXT_PUBLIC_ZAMA_GATEWAY_URL=https://gateway.sepolia.zama.ai
NEXT_PUBLIC_ZAMA_RELAYER_URL=https://relayer.sepolia.zama.ai

# Mock mode (true during UI dev, false for Sepolia)
NEXT_PUBLIC_MOCK_MODE=true

# Test wallet private key (for contract tests only, NEVER commit)
# PRIVATE_KEY=
```

---

## 8. Testing

### Mock Mode Tests (always runnable)
- CSV parsing and validation
- UI state transitions (create → preview → success)
- Wallet connection mock (connected/disconnected/wrong network)
- Claim eligibility states
- Error state rendering

### Sepolia Tests (require wallet + ETH)
- `createAirdropAndGetAddress()` → returns valid contract address
- `fundAirdrop()` → transaction confirmed, encrypted state onchain
- `getAirdropStatus()` → returns correct eligibility
- EIP-712 decrypt → returns correct plaintext
- `claimWithSignature()` → tokens transferred to recipient

---

## 9. Build Order

1. Scaffold boilerplate
2. Mock provider + AirdropContext
3. Create Airdrop flow (mock mode first)
4. Claim flow (mock mode first)
5. Dashboard
6. Landing page (independent)
7. Switch to real TokenOps SDK → test on Sepolia
8. Polish, QA, demo video
