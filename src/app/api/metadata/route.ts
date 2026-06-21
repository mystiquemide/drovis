import { NextRequest, NextResponse } from "next/server"
import { read, write, type CampaignMetadata } from "@/lib/db"
import { getAddress } from "viem"
import { createHash } from "crypto"

// Generate a deterministic "IPFS CID" from metadata content.
// In production, this would use Pinata / web3.storage to pin to IPFS.
function mockIpfsCid(data: Omit<CampaignMetadata, "savedAt" | "ipfsCid">): string {
  const hash = createHash("sha256")
    .update(JSON.stringify({ name: data.name, description: data.description }))
    .digest("hex")
  // Mimic a CIDv1 format: bafyrei + 44 base32 chars derived from the hash
  const base32 = hash.slice(0, 44)
  return `bafyrei${base32}`
}

export async function POST(request: NextRequest) {
  let body: {
    airdropAddress?: string
    name?: string
    description?: string
    logoFile?: string // base64 data URI in production
  }

  try {
    body = await request.json()
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body" },
      { status: 400 }
    )
  }

  const { airdropAddress, name, description } = body

  if (!airdropAddress || typeof airdropAddress !== "string") {
    return NextResponse.json(
      { error: "airdropAddress is required" },
      { status: 400 }
    )
  }

  if (!name || typeof name !== "string" || name.trim().length === 0) {
    return NextResponse.json(
      { error: "name is required" },
      { status: 400 }
    )
  }

  // Normalize the address
  let normalizedAddress: string
  try {
    normalizedAddress = getAddress(airdropAddress)
  } catch {
    return NextResponse.json(
      { error: "Invalid airdrop address" },
      { status: 400 }
    )
  }

  const db = await read()
  const campaignIndex = db.campaigns.findIndex(
    (c) => c.address.toLowerCase() === normalizedAddress.toLowerCase()
  )

  if (campaignIndex === -1) {
    return NextResponse.json(
      { error: "Campaign not found. Deploy the airdrop first." },
      { status: 404 }
    )
  }

  const metadata: CampaignMetadata = {
    name: name.trim(),
    description: (description || "").trim(),
    savedAt: Date.now(),
  }

  // Generate IPFS CID (mock for hackathon; use Pinata/web3.storage in production)
  metadata.ipfsCid = mockIpfsCid(metadata)

  // Store metadata on the campaign
  db.campaigns[campaignIndex].metadata = metadata
  await write(db)

  return NextResponse.json({
    ipfsCid: metadata.ipfsCid,
    success: true,
  })
}
