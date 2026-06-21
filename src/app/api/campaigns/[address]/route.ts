import { NextRequest, NextResponse } from "next/server"
import { getCampaigns } from "@/lib/indexer"
import { read } from "@/lib/db"
import { getAddress } from "viem"

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ address: string }> }
) {
  const { address } = await params

  let normalizedAddress: string
  try {
    normalizedAddress = getAddress(address)
  } catch {
    return NextResponse.json(
      { error: "Invalid address" },
      { status: 400 }
    )
  }

  let db
  try {
    db = await getCampaigns()
  } catch {
    db = await read()
  }

  const campaign = db.campaigns.find(
    (c) => c.address.toLowerCase() === normalizedAddress.toLowerCase()
  )

  if (!campaign) {
    return NextResponse.json(
      { error: "Campaign not found" },
      { status: 404 }
    )
  }

  return NextResponse.json({
    address: campaign.address,
    token: campaign.token,
    admin: campaign.admin,
    creator: campaign.creator,
    feeCollector: campaign.feeCollector,
    gasFee: campaign.gasFee,
    startTime: campaign.startTime,
    endTime: campaign.endTime,
    canExtendClaimWindow: campaign.canExtendClaimWindow,
    userSalt: campaign.userSalt,
    deployedAt: campaign.deployedAt,
    totalFunded: campaign.totalFunded,
    claimedCount: campaign.claimedCount,
    claims: campaign.claims,
    metadata: campaign.metadata ?? null,
  })
}
