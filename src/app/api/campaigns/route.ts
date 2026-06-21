import { NextRequest, NextResponse } from "next/server"
import { getCampaigns } from "@/lib/indexer"
import { read } from "@/lib/db"

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const creator = searchParams.get("creator")
  const recipient = searchParams.get("recipient")
  const includeMetadata = searchParams.get("includeMetadata") === "true"

  let db
  try {
    db = await getCampaigns()
  } catch {
    // Fall back to cached data if indexing fails
    db = await read()
  }

  let campaigns = db.campaigns

  if (creator) {
    const creatorLower = creator.toLowerCase()
    campaigns = campaigns.filter(
      (c) => c.creator.toLowerCase() === creatorLower
    )
  }

  if (recipient) {
    const recipientLower = recipient.toLowerCase()
    campaigns = campaigns.filter((c) =>
      c.claims.some((claim) => claim.user.toLowerCase() === recipientLower)
    )
  }

  // Return summary info for each campaign
  const result = campaigns.map((c) => {
    const summary: any = {
      address: c.address,
      token: c.token,
      creator: c.creator,
      deployedAt: c.deployedAt,
      startTime: c.startTime,
      endTime: c.endTime,
      canExtendClaimWindow: c.canExtendClaimWindow,
      totalFunded: c.totalFunded,
      claimedCount: c.claimedCount,
    }
    if (includeMetadata && c.metadata) {
      summary.metadata = c.metadata
    } else if (includeMetadata) {
      summary.metadata = null
    }
    return summary
  })

  return NextResponse.json(result)
}
