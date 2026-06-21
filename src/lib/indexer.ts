import {
  createPublicClient,
  http,
  parseAbiItem,
  getAddress,
} from "viem"
import { sepolia } from "viem/chains"
import { read, write, type CampaignDB, type Campaign, type CampaignClaim } from "./db"

// Sepolia factory address from TokenOps SDK
const FACTORY_ADDRESS = "0xbE6A3B78B36684fFee48De77d47Bc3393F5Acd4c"

// Clone ABI fragment for the Claimed event
const claimedEventAbi = parseAbiItem(
  "event Claimed(address indexed user, bytes32 signatureHash)"
)

function getClient() {
  const rpcUrl =
    process.env.SEPOLIA_RPC_URL ||
    "https://ethereum-sepolia-rpc.publicnode.com"
  return createPublicClient({
    chain: sepolia,
    transport: http(rpcUrl),
  })
}

interface ParsedCreatedEvent {
  address: string
  token: string
  admin: string
  feeCollector: string
  gasFee: bigint
  startTime: number
  endTime: number
  canExtendClaimWindow: boolean
  creator: string
  userSalt: string
  blockNumber: number
}

interface ParsedFundedEvent {
  airdrop: string
  token: string
  transferredAmount: string // hex bytes32 (encrypted euint64)
}

async function fetchCreatedEvents(
  fromBlock: bigint,
  toBlock: bigint | "latest"
): Promise<ParsedCreatedEvent[]> {
  const client = getClient()
  const logs = await client.getLogs({
    address: FACTORY_ADDRESS,
    event: parseAbiItem(
      "event ConfidentialAirdropCreated(address indexed airdrop, address indexed token, address indexed admin, address feeCollector, uint256 gasFee, uint32 startTime, uint32 endTime, bool canExtendClaimWindow, address creator, bytes32 userSalt)"
    ),
    fromBlock,
    toBlock: toBlock === "latest" ? "latest" : toBlock,
  })

  return logs.map((log) => ({
    address: getAddress(log.args.airdrop as string),
    token: getAddress(log.args.token as string),
    admin: getAddress(log.args.admin as string),
    feeCollector: getAddress(log.args.feeCollector as string),
    // viem decodes uint256 as bigint
    gasFee: log.args.gasFee as bigint,
    startTime: Number(log.args.startTime),
    endTime: Number(log.args.endTime),
    canExtendClaimWindow: log.args.canExtendClaimWindow as boolean,
    creator: getAddress(log.args.creator as string),
    userSalt: log.args.userSalt as string,
    blockNumber: Number(log.blockNumber),
  }))
}

async function fetchFundedEvents(
  fromBlock: bigint,
  toBlock: bigint | "latest"
): Promise<ParsedFundedEvent[]> {
  const client = getClient()
  const logs = await client.getLogs({
    address: FACTORY_ADDRESS,
    event: parseAbiItem(
      "event ConfidentialAirdropFunded(address indexed airdrop, address indexed token, bytes32 transferredAmount)"
    ),
    fromBlock,
    toBlock: toBlock === "latest" ? "latest" : toBlock,
  })

  return logs.map((log) => ({
    airdrop: getAddress(log.args.airdrop as string),
    token: getAddress(log.args.token as string),
    // bytes32 is decoded as hex string by viem
    transferredAmount: (log.args.transferredAmount as string) ?? "0x0",
  }))
}

async function fetchClaimedEvents(
  airdropAddress: string,
  fromBlock: bigint,
  toBlock: bigint | "latest"
): Promise<CampaignClaim[]> {
  const client = getClient()
  const logs = await client.getLogs({
    address: getAddress(airdropAddress),
    event: claimedEventAbi,
    fromBlock,
    toBlock: toBlock === "latest" ? "latest" : toBlock,
  })

  return logs.map((log) => ({
    user: getAddress(log.args.user as string),
    signatureHash: log.args.signatureHash as string,
    blockNumber: Number(log.blockNumber),
  }))
}

/**
 * Full re-index: fetch all events from block 0 to latest.
 * Replaces the entire campaign data.
 */
export async function indexAll(): Promise<CampaignDB> {
  const client = getClient()
  const latestBlock = await client.getBlockNumber()

  // Fetch created events from block 0
  const createdEvents = await fetchCreatedEvents(BigInt(0), latestBlock)

  // Fetch funded events
  const fundedEvents = await fetchFundedEvents(BigInt(0), latestBlock)

  // Build campaign map from created events
  const campaignMap = new Map<string, Campaign>()
  for (const ev of createdEvents) {
    const addr = ev.address.toLowerCase()
    campaignMap.set(addr, {
      address: ev.address,
      token: ev.token,
      admin: ev.admin,
      feeCollector: ev.feeCollector,
      gasFee: ev.gasFee.toString(),
      startTime: ev.startTime,
      endTime: ev.endTime,
      canExtendClaimWindow: ev.canExtendClaimWindow,
      creator: ev.creator,
      userSalt: ev.userSalt,
      deployedAt: ev.blockNumber,
      totalFunded: "0",
      claimedCount: 0,
      claims: [],
    })
  }

  // Apply funded events
  for (const ev of fundedEvents) {
    const addr = ev.airdrop.toLowerCase()
    const campaign = campaignMap.get(addr)
    if (campaign) {
      const prev = BigInt(campaign.totalFunded)
      const amount = BigInt(ev.transferredAmount)
      campaign.totalFunded = (prev + amount).toString()
    }
  }

  const campaigns = Array.from(campaignMap.values())

  // Fetch Claimed events for each campaign
  for (const campaign of campaigns) {
    try {
      const claims = await fetchClaimedEvents(
        campaign.address,
        BigInt(0),
        latestBlock
      )
      campaign.claims = claims
      campaign.claimedCount = claims.length
    } catch {
      // If the clone doesn't exist yet or query fails, skip
      campaign.claims = []
      campaign.claimedCount = 0
    }
  }

  const db: CampaignDB = {
    lastIndexedBlock: Number(latestBlock),
    campaigns,
  }

  await write(db)
  return db
}

/**
 * Incremental index: only fetch events since the last indexed block.
 * Updates existing campaigns and adds new ones.
 */
export async function indexNew(): Promise<CampaignDB> {
  const db = await read()
  const client = getClient()
  const latestBlock = await client.getBlockNumber()

  const fromBlock = BigInt(db.lastIndexedBlock + 1)
  if (fromBlock > latestBlock) {
    return db // nothing new
  }

  // Fetch new created events
  const createdEvents = await fetchCreatedEvents(fromBlock, latestBlock)

  // Fetch new funded events
  const fundedEvents = await fetchFundedEvents(fromBlock, latestBlock)

  // Build a map of existing campaigns by lowercase address
  const campaignMap = new Map<string, Campaign>()
  for (const c of db.campaigns) {
    campaignMap.set(c.address.toLowerCase(), c)
  }

  // Add new campaigns from created events
  for (const ev of createdEvents) {
    const addr = ev.address.toLowerCase()
    if (!campaignMap.has(addr)) {
      campaignMap.set(addr, {
        address: ev.address,
        token: ev.token,
        admin: ev.admin,
        feeCollector: ev.feeCollector,
        gasFee: ev.gasFee.toString(),
        startTime: ev.startTime,
        endTime: ev.endTime,
        canExtendClaimWindow: ev.canExtendClaimWindow,
        creator: ev.creator,
        userSalt: ev.userSalt,
        deployedAt: ev.blockNumber,
        totalFunded: "0",
        claimedCount: 0,
        claims: [],
      })
    }
  }

  // Apply new funded events
  for (const ev of fundedEvents) {
    const addr = ev.airdrop.toLowerCase()
    const campaign = campaignMap.get(addr)
    if (campaign) {
      const prev = BigInt(campaign.totalFunded)
      const amount = BigInt(ev.transferredAmount)
      campaign.totalFunded = (prev + amount).toString()
    }
  }

  const campaigns = Array.from(campaignMap.values())

  // Fetch new Claimed events for each campaign
  for (const campaign of campaigns) {
    try {
      const newClaims = await fetchClaimedEvents(
        campaign.address,
        fromBlock,
        latestBlock
      )
      if (newClaims.length > 0) {
        campaign.claims = [...campaign.claims, ...newClaims]
        campaign.claimedCount = campaign.claims.length
      }
    } catch {
      // skip
    }
  }

  const updated: CampaignDB = {
    lastIndexedBlock: Number(latestBlock),
    campaigns,
  }

  await write(updated)
  return updated
}

/**
 * Get campaigns, optionally triggering an incremental re-index first.
 */
export async function getCampaigns(): Promise<CampaignDB> {
  try {
    return await indexNew()
  } catch {
    // If RPC is down, fall back to cached data
    return read()
  }
}
