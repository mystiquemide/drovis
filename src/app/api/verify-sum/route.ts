import { NextRequest, NextResponse } from "next/server"
import { getAddress, createWalletClient, http, type Address, type Hex } from "viem"
import { sepolia } from "viem/chains"
import { privateKeyToAccount } from "viem/accounts"
import {
  getVerifiableSumAddress,
  submitAllocationSum,
  getVerificationStatus,
} from "@/lib/verifiable-sum"

// ---------------------------------------------------------------------------
// POST /api/verify-sum
// Submit encrypted allocation sum to DrovisVerifiableSum V3.
// Features 1+2+3: homomorphic sum, encrypted discrepancy, live gate.
// ---------------------------------------------------------------------------

export async function POST(request: NextRequest) {
  // --- Parse and validate body ---
  let body: {
    airdropAddress?: string
    handles?: string[]
    totalFunded?: string
  }

  try {
    body = await request.json()
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body" },
      { status: 400 },
    )
  }

  const { airdropAddress, handles, totalFunded } = body

  // airdropAddress
  if (!airdropAddress || typeof airdropAddress !== "string") {
    return NextResponse.json(
      { error: "airdropAddress is required" },
      { status: 400 },
    )
  }

  let normalizedAirdrop: Address
  try {
    normalizedAirdrop = getAddress(airdropAddress)
  } catch {
    return NextResponse.json(
      { error: "Invalid airdrop address" },
      { status: 400 },
    )
  }

  // handles
  if (!Array.isArray(handles) || handles.length === 0) {
    return NextResponse.json(
      { error: "handles must be a non-empty array of hex strings (euint64 ciphertext handles)" },
      { status: 400 },
    )
  }

  for (const h of handles) {
    if (typeof h !== "string" || !h.startsWith("0x")) {
      return NextResponse.json(
        { error: "Each handle must be a 0x-prefixed hex string" },
        { status: 400 },
      )
    }
  }

  // totalFunded — encrypted euint64 handle
  if (!totalFunded || typeof totalFunded !== "string" || !totalFunded.startsWith("0x")) {
    return NextResponse.json(
      {
        error:
          "totalFunded must be a 0x-prefixed hex string (encrypted euint64 handle). " +
          "Encrypt the plaintext total via the Zama fhEVM relayer before calling this endpoint.",
      },
      { status: 400 },
    )
  }

  // --- Check server-side signer ---
  const privateKey = process.env.PRIVATE_KEY
  if (!privateKey) {
    return NextResponse.json(
      { error: "Server-side PRIVATE_KEY is not configured" },
      { status: 500 },
    )
  }

  const verifierAddr = getVerifiableSumAddress()
  if (!verifierAddr) {
    return NextResponse.json(
      {
        error:
          "DrovisVerifiableSum contract not yet deployed. " +
          "Deploy contracts/DrovisVerifiableSum.sol to Sepolia and set NEXT_PUBLIC_VERIFIABLE_SUM_ADDRESS in .env.local.",
      },
      { status: 503 },
    )
  }

  // --- Call the V3 contract ---
  try {
    const account = privateKeyToAccount(privateKey as Hex)

    const walletClient = createWalletClient({
      chain: sepolia,
      transport: http(
        process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL ||
          process.env.SEPOLIA_RPC_URL ||
          "https://ethereum-sepolia-rpc.publicnode.com",
      ),
      account,
    })

    const result = await submitAllocationSum(walletClient, verifierAddr, {
      airdropAddress: normalizedAirdrop,
      handles: handles as Hex[],
      totalFundedHandle: totalFunded as Hex,
    })

    return NextResponse.json({
      finalized: result.finalized,
      txHash: result.txHash,
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error"
    return NextResponse.json(
      { error: `Verification transaction failed: ${message}` },
      { status: 500 },
    )
  }
}

// ---------------------------------------------------------------------------
// GET /api/verify-sum?airdrop=0x...
// Read verification status (finalized, discrepancy, attestation count, etc.)
// ---------------------------------------------------------------------------

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const airdrop = searchParams.get("airdrop")

  if (!airdrop) {
    return NextResponse.json(
      { error: "airdrop query parameter is required" },
      { status: 400 },
    )
  }

  let normalizedAirdrop: Address
  try {
    normalizedAirdrop = getAddress(airdrop)
  } catch {
    return NextResponse.json(
      { error: "Invalid airdrop address" },
      { status: 400 },
    )
  }

  const verifierAddr = getVerifiableSumAddress()
  if (!verifierAddr) {
    return NextResponse.json(
      { error: "DrovisVerifiableSum contract not yet deployed." },
      { status: 503 },
    )
  }

  try {
    const { createPublicClient, http: viemHttp } = await import("viem")

    const publicClient = createPublicClient({
      chain: sepolia,
      transport: viemHttp(
        process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL ||
          process.env.SEPOLIA_RPC_URL ||
          "https://ethereum-sepolia-rpc.publicnode.com",
      ),
    })

    const status = await getVerificationStatus(
      publicClient,
      verifierAddr,
      normalizedAirdrop,
    )

    return NextResponse.json({
      airdrop: normalizedAirdrop,
      ...status,
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error"
    return NextResponse.json(
      { error: `Failed to read verification status: ${message}` },
      { status: 500 },
    )
  }
}
