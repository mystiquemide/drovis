import { promises as fs } from "fs"
import path from "path"

const DATA_DIR = path.resolve(process.cwd(), "data")
const DB_PATH = path.join(DATA_DIR, "campaigns.json")

export interface CampaignClaim {
  user: string
  signatureHash: string
  blockNumber: number
}

export interface CampaignMetadata {
  name: string
  description: string
  logoCid?: string
  ipfsCid?: string
  savedAt: number
}

export interface Campaign {
  address: string
  token: string
  admin: string
  feeCollector: string
  gasFee: string
  startTime: number
  endTime: number
  canExtendClaimWindow: boolean
  creator: string
  userSalt: string
  deployedAt: number
  totalFunded: string
  claimedCount: number
  claims: CampaignClaim[]
  metadata?: CampaignMetadata
}

export interface CampaignDB {
  lastIndexedBlock: number
  campaigns: Campaign[]
}

function emptyDB(): CampaignDB {
  return { lastIndexedBlock: 0, campaigns: [] }
}

async function ensureDataDir(): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true })
}

export async function read(): Promise<CampaignDB> {
  await ensureDataDir()
  try {
    const raw = await fs.readFile(DB_PATH, "utf-8")
    const parsed = JSON.parse(raw) as CampaignDB
    if (
      typeof parsed.lastIndexedBlock === "number" &&
      Array.isArray(parsed.campaigns)
    ) {
      return parsed
    }
    return emptyDB()
  } catch {
    return emptyDB()
  }
}

export async function write(data: CampaignDB): Promise<void> {
  await ensureDataDir()
  await fs.writeFile(DB_PATH, JSON.stringify(data, null, 2), "utf-8")
}
