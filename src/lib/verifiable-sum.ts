import {
  type Address,
  type Hex,
  type PublicClient,
  type WalletClient,
  createPublicClient,
  http,
  getContract,
} from "viem"
import { sepolia } from "viem/chains"

// ---------------------------------------------------------------------------
// Contract address
// ---------------------------------------------------------------------------

export function getVerifiableSumAddress(): Address | null {
  const addr = process.env.NEXT_PUBLIC_VERIFIABLE_SUM_ADDRESS
  if (!addr || addr === "0x0000000000000000000000000000000000000000") return null
  return addr as Address
}

// ---------------------------------------------------------------------------
// V3 ABI (DrovisVerifiableSum — all 5 features)
// ---------------------------------------------------------------------------

export const DrovisVerifiableSumAbi = [
  // ── Core: submit allocation sum (Feature 1+2) ──
  {
    type: "function",
    name: "submitAllocationSum",
    inputs: [
      { name: "airdrop", type: "address", internalType: "address" },
      { name: "allocations", type: "bytes32[]", internalType: "euint64[]" },
      { name: "totalFunded", type: "bytes32", internalType: "euint64" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  // ── Feature 5: attestation ──
  {
    type: "function",
    name: "attest",
    inputs: [
      { name: "airdrop", type: "address", internalType: "address" },
      { name: "discrepancy", type: "bytes32", internalType: "euint64" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  // ── Feature 3: require verified (gate) ──
  {
    type: "function",
    name: "requireVerified",
    inputs: [{ name: "airdrop", type: "address", internalType: "address" }],
    outputs: [],
    stateMutability: "view",
  },
  // ── Read status ──
  {
    type: "function",
    name: "isVerified",
    inputs: [{ name: "airdrop", type: "address", internalType: "address" }],
    outputs: [{ name: "", type: "bool", internalType: "bool" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "getDiscrepancy",
    inputs: [{ name: "airdrop", type: "address", internalType: "address" }],
    outputs: [{ name: "", type: "bytes32", internalType: "euint64" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "getSum",
    inputs: [{ name: "airdrop", type: "address", internalType: "address" }],
    outputs: [{ name: "", type: "bytes32", internalType: "euint64" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "getVerification",
    inputs: [{ name: "airdrop", type: "address", internalType: "address" }],
    outputs: [
      { name: "verifiedAt", type: "uint256", internalType: "uint256" },
      { name: "finalized", type: "bool", internalType: "bool" },
      { name: "attestationCount", type: "uint256", internalType: "uint256" },
    ],
    stateMutability: "view",
  },
  // ── Feature 4: Merkle batch ──
  {
    type: "function",
    name: "submitMerkleRoot",
    inputs: [{ name: "root", type: "bytes32", internalType: "bytes32" }],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "verifyMerkleProof",
    inputs: [
      { name: "airdrop", type: "address", internalType: "address" },
      { name: "proof", type: "bytes32[]", internalType: "bytes32[]" },
    ],
    outputs: [{ name: "", type: "bool", internalType: "bool" }],
    stateMutability: "view",
  },
  // ── Admin ──
  {
    type: "function",
    name: "resetVerification",
    inputs: [{ name: "airdrop", type: "address", internalType: "address" }],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "isVerifier",
    inputs: [{ name: "", type: "address", internalType: "address" }],
    outputs: [{ name: "", type: "bool", internalType: "bool" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "threshold",
    inputs: [],
    outputs: [{ name: "", type: "uint256", internalType: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "merkleRoot",
    inputs: [],
    outputs: [{ name: "", type: "bytes32", internalType: "bytes32" }],
    stateMutability: "view",
  },
  // ── Events ──
  {
    type: "event",
    name: "AllocationSumSubmitted",
    inputs: [
      { name: "airdrop", type: "address", indexed: true },
      { name: "verifier", type: "address", indexed: true },
    ],
  },
  {
    type: "event",
    name: "AttestationSubmitted",
    inputs: [
      { name: "airdrop", type: "address", indexed: true },
      { name: "verifier", type: "address", indexed: true },
    ],
  },
  {
    type: "event",
    name: "VerificationThresholdMet",
    inputs: [
      { name: "airdrop", type: "address", indexed: true },
      { name: "attestations", type: "uint256" },
    ],
  },
  {
    type: "event",
    name: "MerkleRootUpdated",
    inputs: [{ name: "newRoot", type: "bytes32" }],
  },
  {
    type: "event",
    name: "VerificationReset",
    inputs: [{ name: "airdrop", type: "address", indexed: true }],
  },
] as const

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface SubmitAllocationSumParams {
  airdropAddress: Address
  handles: readonly Hex[]
  totalFundedHandle: Hex
}

export interface VerificationResult {
  finalized: boolean
  txHash: Hex
}

export interface VerificationStatus {
  finalized: boolean
  verifiedAt: number
  attestationCount: number
  discrepancy: Hex
  sum: Hex
}

// ---------------------------------------------------------------------------
// Core: submitAllocationSum (Feature 1+2)
// ---------------------------------------------------------------------------

export async function submitAllocationSum(
  walletClient: WalletClient,
  verifierAddress: Address,
  params: SubmitAllocationSumParams,
): Promise<VerificationResult> {
  const account = walletClient.account
  if (!account) throw new Error("WalletClient must have an account configured")

  const hash = await walletClient.writeContract({
    chain: sepolia,
    address: verifierAddress,
    abi: DrovisVerifiableSumAbi,
    functionName: "submitAllocationSum",
    args: [params.airdropAddress, params.handles, params.totalFundedHandle],
    account,
  } as any)

  const publicClient = createPublicClient({
    chain: sepolia,
    transport: http(),
  })

  const receipt = await publicClient.waitForTransactionReceipt({ hash })

  const finalized = await publicClient.readContract({
    address: verifierAddress,
    abi: DrovisVerifiableSumAbi,
    functionName: "isVerified",
    args: [params.airdropAddress],
  })

  return {
    finalized: finalized as boolean,
    txHash: hash,
  }
}

// ---------------------------------------------------------------------------
// Read verification status
// ---------------------------------------------------------------------------

export async function getVerificationStatus(
  publicClient: PublicClient,
  verifierAddress: Address,
  airdropAddress: Address,
): Promise<VerificationStatus> {
  const [finalized, discrepancy, sum, verification] = await Promise.all([
    publicClient.readContract({
      address: verifierAddress,
      abi: DrovisVerifiableSumAbi,
      functionName: "isVerified",
      args: [airdropAddress],
    }),
    publicClient.readContract({
      address: verifierAddress,
      abi: DrovisVerifiableSumAbi,
      functionName: "getDiscrepancy",
      args: [airdropAddress],
    }),
    publicClient.readContract({
      address: verifierAddress,
      abi: DrovisVerifiableSumAbi,
      functionName: "getSum",
      args: [airdropAddress],
    }),
    publicClient.readContract({
      address: verifierAddress,
      abi: DrovisVerifiableSumAbi,
      functionName: "getVerification",
      args: [airdropAddress],
    }),
  ])

  const [verifiedAt, , attestationCount] = verification as [bigint, boolean, bigint]

  return {
    finalized: finalized as boolean,
    verifiedAt: Number(verifiedAt),
    attestationCount: Number(attestationCount),
    discrepancy: discrepancy as Hex,
    sum: sum as Hex,
  }
}

// ---------------------------------------------------------------------------
// Feature 5: attest
// ---------------------------------------------------------------------------

export async function attestVerification(
  walletClient: WalletClient,
  verifierAddress: Address,
  airdropAddress: Address,
  discrepancyHandle: Hex,
): Promise<{ txHash: Hex }> {
  const account = walletClient.account
  if (!account) throw new Error("WalletClient must have an account configured")

  const hash = await walletClient.writeContract({
    chain: sepolia,
    address: verifierAddress,
    abi: DrovisVerifiableSumAbi,
    functionName: "attest",
    args: [airdropAddress, discrepancyHandle],
    account,
  } as any)

  return { txHash: hash }
}

// ---------------------------------------------------------------------------
// Feature 4: Merkle
// ---------------------------------------------------------------------------

export async function submitMerkleRoot(
  walletClient: WalletClient,
  verifierAddress: Address,
  root: Hex,
): Promise<{ txHash: Hex }> {
  const account = walletClient.account
  if (!account) throw new Error("WalletClient must have an account configured")

  const hash = await walletClient.writeContract({
    chain: sepolia,
    address: verifierAddress,
    abi: DrovisVerifiableSumAbi,
    functionName: "submitMerkleRoot",
    args: [root],
    account,
  } as any)

  return { txHash: hash }
}

export async function verifyMerkleProof(
  publicClient: PublicClient,
  verifierAddress: Address,
  airdropAddress: Address,
  proof: readonly Hex[],
): Promise<boolean> {
  const valid = await publicClient.readContract({
    address: verifierAddress,
    abi: DrovisVerifiableSumAbi,
    functionName: "verifyMerkleProof",
    args: [airdropAddress, proof],
  })

  return valid as boolean
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export async function resetVerification(
  walletClient: WalletClient,
  verifierAddress: Address,
  airdropAddress: Address,
): Promise<{ txHash: Hex }> {
  const account = walletClient.account
  if (!account) throw new Error("WalletClient must have an account configured")

  const hash = await walletClient.writeContract({
    chain: sepolia,
    address: verifierAddress,
    abi: DrovisVerifiableSumAbi,
    functionName: "resetVerification",
    args: [airdropAddress],
    account,
  } as any)

  return { txHash: hash }
}

// ---------------------------------------------------------------------------
// getContract helper
// ---------------------------------------------------------------------------

export function getVerifiableSumContract(
  publicClient: PublicClient,
  verifierAddress: Address,
) {
  return getContract({
    address: verifierAddress,
    abi: DrovisVerifiableSumAbi,
    client: publicClient,
  })
}
