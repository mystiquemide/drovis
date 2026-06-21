/**
 * Drovis Demo Pre-Scripter — Deploy, Fund & Sign
 * ===============================================
 *
 * Runs the complete server-side FHE lifecycle so the hackathon demo can show
 * a real create-to-claim walkthrough without manual relayer steps.
 *
 * What it does:
 *   1. Creates a RelayerNode encryptor (Zama Sepolia)
 *   2. Deploys a ConfidentialAirdrop clone via TokenOps factory
 *   3. Encrypts amounts PER RECIPIENT (bound to recipient, not admin)
 *   4. Funds each recipient's allocation onchain
 *   5. Signs EIP-712 claim authorizations for each recipient
 *   6. Outputs shareable claim URLs in the format the claim page expects
 *
 * Usage:
 *   cp .env.local .env.local.backup
 *   # Edit the CONFIG block below with your token address + recipient list
 *   npx tsx scripts/fund-airdrop.ts
 *
 * Requirements:
 *   - Node.js >= 22
 *   - PRIVATE_KEY env var set (Sepolia test wallet with ETH + tokens)
 *   - SEPOLIA_RPC_URL env var set (Infura / Alchemy / public)
 */

import "dotenv/config";
import {
  createPublicClient,
  createWalletClient,
  http,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import {
  createConfidentialAirdropFactoryClient,
  encryptUint64,
  signClaimAuthorization,
  type EncryptedInput,
} from "@tokenops/sdk/fhe-airdrop";
import { RelayerNode, SepoliaConfig } from "@zama-fhe/sdk/node";

// ─── CONFIG ────────────────────────────────────────────────────────────────────
// Edit these before running.

const TOKEN_ADDRESS: Address =
  "0x8FcF1E9Fa6E19c269bB05BfA9ca2048E6fE45fd6"; // cUSDT on Sepolia (example — replace with real)

const CAMPAIGN_NAME = "Drovis Demo Airdrop";

const RECIPIENTS: { address: Address; amount: bigint }[] = [
  // Demo recipients — replace with real Sepolia test addresses
  {
    address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
    amount: 500_000000n, // 500 tokens (6 decimals = ERC-7984 standard)
  },
  {
    address: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
    amount: 1_000_000000n,
  },
  {
    address: "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
    amount: 250_000000n,
  },
];

// Campaign window: 90 days from now
const NOW = Math.floor(Date.now() / 1000);
const START_TIMESTAMP = NOW;
const END_TIMESTAMP = NOW + 90 * 24 * 60 * 60;
const CAN_EXTEND_CLAIM_WINDOW = true;

// ─── VALIDATION ────────────────────────────────────────────────────────────────

function envVar(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} must be set in environment.`);
  return v;
}

function require(condition: boolean, msg: string): asserts condition {
  if (!condition) throw new Error(msg);
}

// ─── MAIN ──────────────────────────────────────────────────────────────────────

async function main() {
  console.log("=== Drovis Demo Pre-Scripter ===\n");

  // 1. Wallet setup
  const privateKey = envVar("PRIVATE_KEY") as Hex;
  const sepoliaRpc = envVar("SEPOLIA_RPC_URL");
  const account = privateKeyToAccount(privateKey);

  const publicClient = createPublicClient({
    chain: sepolia,
    transport: http(sepoliaRpc),
  });

  const walletClient = createWalletClient({
    chain: sepolia,
    transport: http(sepoliaRpc),
    account,
  });

  const adminAddress = account.address;
  console.log(`Admin wallet:  ${adminAddress}`);
  console.log(`Token:         ${TOKEN_ADDRESS}`);
  console.log(`Recipients:    ${RECIPIENTS.length}`);
  console.log();

  // 2. RelayerNode — FHE encryptor (worker-thread pool)
  console.log("Starting Zama RelayerNode...");
  const encryptor = new RelayerNode({
    transports: { [sepolia.id]: SepoliaConfig },
    getChainId: async () => sepolia.id,
    poolSize: 2,
  });

  // 3. Factory client
  const factory = createConfidentialAirdropFactoryClient({
    publicClient,
    walletClient,
    encryptor,
  });

  // 4. Deploy airdrop clone
  const userSalt = `0x${Date.now().toString(16).padStart(64, "0")}` as Hex;

  console.log("Deploying airdrop clone...");
  const { hash: deployHash, airdrop: airdropAddress } =
    await factory.createConfidentialAirdrop({
      params: {
        token: TOKEN_ADDRESS,
        startTimestamp: START_TIMESTAMP,
        endTimestamp: END_TIMESTAMP,
        canExtendClaimWindow: CAN_EXTEND_CLAIM_WINDOW,
        admin: adminAddress,
      },
      userSalt,
    });

  console.log(`  Clone deployed: ${airdropAddress}`);
  console.log(`  TX:             ${deployHash}`);
  console.log();

  // 5. Encrypt amounts per recipient
  // CRITICAL: userAddress MUST be the recipient, not the admin.
  // The contract's FHE.fromExternal rejects proofs bound to any other address.
  console.log("Encrypting allocations (FHE)...");
  const encryptedInputs: EncryptedInput[] = [];
  for (const r of RECIPIENTS) {
    process.stdout.write(`  ${r.amount.toLocaleString()} for ${r.address.slice(0, 10)}... `);
    const ei = await encryptUint64({
      encryptor,
      contractAddress: airdropAddress,
      userAddress: r.address, // ← recipient, not admin!
      value: r.amount,
    });
    encryptedInputs.push(ei);
    console.log("done");
  }
  console.log();

  // 6. Fund each recipient
  console.log("Funding airdrop (one tx per recipient)...");
  // NOTE: Factory must be an ERC-7984 operator on the token.
  // If not set, run: token.setOperator(factoryAddress, deadline)
  const defaultGasFee = await factory.defaultGasFee();

  for (let i = 0; i < RECIPIENTS.length; i++) {
    const r = RECIPIENTS[i];
    const ei = encryptedInputs[i];
    process.stdout.write(`  Funding ${r.address.slice(0, 10)}... `);
    try {
      const txHash = await factory.fundConfidentialAirdrop({
        token: TOKEN_ADDRESS,
        params: {
          token: TOKEN_ADDRESS,
          startTimestamp: START_TIMESTAMP,
          endTimestamp: END_TIMESTAMP,
          canExtendClaimWindow: CAN_EXTEND_CLAIM_WINDOW,
          admin: adminAddress,
        },
        userSalt,
        deployer: adminAddress,
        gasFee: defaultGasFee,
        encryptedInput: ei,
      });
      console.log(`done (${txHash.slice(0, 18)}...)`);
    } catch (err) {
      console.error(
        `FAILED: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
  console.log();

  // 7. Sign EIP-712 claim authorizations
  console.log("Signing claim authorizations (EIP-712)...");
  const claimUrls: string[] = [];
  for (let i = 0; i < RECIPIENTS.length; i++) {
    const r = RECIPIENTS[i];
    const ei = encryptedInputs[i];
    process.stdout.write(`  Signing for ${r.address.slice(0, 10)}... `);
    const signature = await signClaimAuthorization({
      walletClient,
      airdropAddress,
      recipient: r.address,
      encryptedAmountHandle: ei.handle,
    });
    console.log("done");

    // Build claim URL in the format the claim page expects:
    // /claim/{airdropAddress}?handle=<handle>&proof=<proof>&signature=<sig>
    const origin = process.env.DROVIS_ORIGIN || "http://localhost:3000";
    const url = new URL(`/claim/${airdropAddress}`, origin);
    url.searchParams.set("handle", ei.handle);
    url.searchParams.set("proof", ei.inputProof);
    url.searchParams.set("signature", signature);
    claimUrls.push(url.toString());
  }
  console.log();

  // 8. Output: claim URLs
  console.log("══════════════════════════════════════════════════════");
  console.log("  CLAIM URLS (share with recipients)");
  console.log("══════════════════════════════════════════════════════");
  for (let i = 0; i < claimUrls.length; i++) {
    console.log(`\n  Recipient ${i + 1}: ${RECIPIENTS[i].address}`);
    console.log(`  Amount:     ${RECIPIENTS[i].amount.toLocaleString()}`);
    console.log(`  URL:        ${claimUrls[i]}`);
  }
  console.log("\n──────────────────────────────────────────────────────");
  console.log("  DEMO SUMMARY");
  console.log("──────────────────────────────────────────────────────");
  console.log(`  Airdrop:    ${airdropAddress}`);
  console.log(`  Token:      ${TOKEN_ADDRESS}`);
  console.log(`  Recipients: ${RECIPIENTS.length}`);
  console.log(
    `  Total:      ${RECIPIENTS.reduce((s, r) => s + r.amount, 0n).toLocaleString()}`,
  );
  console.log(`  Deploy TX:  ${deployHash}`);
  console.log(`  Claim page: /claim/${airdropAddress}?handle=...&proof=...&signature=...`);
  console.log("\n=== Done ===\n");

  // 9. Cleanup
  encryptor.terminate();
}

main().catch((err) => {
  console.error("FATAL:", err);
  process.exit(1);
});
