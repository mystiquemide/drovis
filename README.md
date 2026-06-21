# Drovis — Confidential Token Distribution on Zama fhEVM

**Confidential airdrops that keep recipient allocations hidden onchain. Built for founders who need private token distribution, and recipients who want to claim without revealing their bag size.**

![Built on Zama fhEVM + TokenOps SDK](https://img.shields.io/badge/Built%20on-Zama%20fhEVM%20%2B%20TokenOps%20SDK-7c3aed)

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────────┐
│                          DROVIS FRONTEND                             │
│                        (Next.js 16 + Vercel)                         │
│                                                                      │
│  ┌──────────┐    ┌──────────────┐    ┌──────────────┐               │
│  │  Creator  │───▶│  TokenOps    │───▶│   Sepolia    │───▶  Zama     │
│  │    UI     │    │     SDK      │    │   Testnet    │     Gateway   │
│  └──────────┘    └──────────────┘    └──────────────┘               │
│       │               │                     │                        │
│  Upload CSV     Factory.deploy()      FHE Encrypted          EIP-712 │
│  + connect      + fundAirdrop()       onchain data          verify   │
│       │               │                     │                        │
│  ┌───────┐      ┌──────────┐         ┌──────────────┐               │
│  │ Claim │◀─────│ EIP-712  │◀────────│  Recipient   │               │
│  │  UI   │      │  signed  │         │   decrypts   │               │
│  └───────┘      └──────────┘         └──────────────┘               │
└─────────────────────────────────────────────────────────────────────┘
```

## How It Works

### 1. Create
Founders upload a recipient list (CSV: `address,amount`) and deploy an encrypted airdrop to Sepolia via the TokenOps confidential airdrop factory. Amounts are FHE-encrypted before hitting the chain — no amounts ever appear in plaintext on Etherscan.

### 2. Encrypt via FHE
The TokenOps SDK coordinates with the Zama fhEVM relayer to encrypt each recipient's allocation. Encrypted data is stored onchain. Each recipient gets a unique claim URL with an EIP-712 signature and an FHE input proof.

### 3. Claim with EIP-712
Recipients connect their wallet, verify eligibility via the signed permit, decrypt their allocation through the Zama Gateway, and claim their tokens — all without exposing their amount to anyone else on the network.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Framework | Next.js 16 (App Router) |
| Web3 | wagmi v2, viem v2, RainbowKit v2 |
| Confidential Compute | TokenOps SDK (`fhe-airdrop` factory), Zama SDK v3 |
| FHE Gateway | Zama Gateway (Sepolia) |
| Signatures | EIP-712 typed data permits |
| Chain | Sepolia testnet |
| Styling | Tailwind CSS v4 |
| Hosting | Vercel |

## Quick Start

```bash
# Clone the repository
git clone https://github.com/MystiqueMide/drovis.git
cd drovis

# Install dependencies (Node.js >= 22 required)
pnpm install

# Set environment variables
cp .env.example .env.local
# Edit .env.local with your keys:
#   NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID=...
#   NEXT_PUBLIC_SEPOLIA_RPC_URL=...

# Start the development server
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000) and connect your wallet (Sepolia testnet).

## Demo

Live demo: [drovis.vercel.app](https://drovis.vercel.app)

Demo video: *link coming soon*

## Links

- [Zama Developer Program](https://www.zama.ai/developer-program) — Season 3, Special Bounty Track
- [TokenOps SDK](https://www.npmjs.com/package/@tokenops/sdk) — Confidential airdrop factory
- [ERC-7984](https://eips.ethereum.org/EIPS/eip-7984) — Confidential ERC-20 token standard
- [Zama fhEVM](https://docs.zama.ai/fhevm) — Fully Homomorphic Encryption on Ethereum

## License

MIT — see [LICENSE](LICENSE) for details.

---

Built for the **Zama Developer Program Mainnet Season 3 × TokenOps Bounty** (submission deadline: July 7, 2026).
