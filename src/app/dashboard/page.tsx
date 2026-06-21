"use client"

import { useState, useEffect } from "react"
import { useAccount } from "wagmi"
import Link from "next/link"

interface CampaignSummary {
  address: string
  token: string
  creator: string
  deployedAt: number
  startTime: number
  endTime: number
  totalFunded: string
  claimedCount: number
  metadata?: { name: string; description: string } | null
}

function getStatus(c: CampaignSummary) {
  const now = Math.floor(Date.now() / 1000)
  if (c.endTime < now) return "Ended"
  if (c.startTime > now) return "Upcoming"
  return "Active"
}

function statusColor(status: string) {
  if (status === "Active") return "text-emerald-400 bg-emerald-500/10"
  if (status === "Upcoming") return "text-amber-400 bg-amber-500/10"
  return "text-red-400 bg-red-500/10"
}

function formatDate(ts: number): string {
  return new Date(ts * 1000).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  })
}

export default function DashboardPage() {
  const { address: userAddress } = useAccount()
  const [campaigns, setCampaigns] = useState<CampaignSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const fetchCampaigns = async () => {
      try {
        setLoading(true)
        setError(null)

        const params = new URLSearchParams()
        if (userAddress) params.set("creator", userAddress)
        params.set("includeMetadata", "true")

        const res = await fetch(`/api/campaigns?${params.toString()}`)
        if (!res.ok) throw new Error("Failed to fetch campaigns")
        const data: CampaignSummary[] = await res.json()

        setCampaigns(data)
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to load campaigns"
        )
      } finally {
        setLoading(false)
      }
    }
    fetchCampaigns()
  }, [userAddress])

  // Loading state
  if (loading) {
    return (
      <div className="pt-24 px-4">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-2xl font-bold text-white">Dashboard</h1>
          <p className="mt-2 text-gray-400">
            Overview of your confidential airdrop campaigns.
          </p>
          <div className="mt-12 flex flex-col items-center gap-4 py-12">
            <div className="h-10 w-10 animate-spin rounded-full border-3 border-violet-500/20 border-t-violet-500" />
            <p className="text-gray-400">Loading campaigns...</p>
          </div>
        </div>
      </div>
    )
  }

  // Error state
  if (error) {
    return (
      <div className="pt-24 px-4">
        <div className="mx-auto max-w-6xl">
          <h1 className="text-2xl font-bold text-white">Dashboard</h1>
          <p className="mt-2 text-gray-400">
            Overview of your confidential airdrop campaigns.
          </p>
          <div className="mt-8 rounded-xl border border-red-500/20 bg-red-500/5 p-8 text-center">
            <h3 className="text-lg font-semibold text-red-400">Error</h3>
            <p className="mt-2 text-sm text-gray-400">{error}</p>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="pt-24 px-4">
      <div className="mx-auto max-w-6xl">
        <div className="flex items-center justify-between flex-wrap gap-4">
          <div>
            <h1 className="text-2xl font-bold text-white">Dashboard</h1>
            <p className="mt-2 text-gray-400">
              Overview of your confidential airdrop campaigns.
            </p>
          </div>
          {campaigns.length > 0 && (
            <Link
              href="/create"
              className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-violet-500"
            >
              New Campaign
            </Link>
          )}
        </div>

        {/* Empty state */}
        {campaigns.length === 0 && (
          <div className="mt-12 rounded-xl border border-gray-800 bg-gray-900/50 p-12 text-center">
            <p className="text-4xl">📦</p>
            <h3 className="mt-4 text-lg font-semibold text-white">
              No campaigns yet
            </h3>
            <p className="mt-2 text-sm text-gray-400">
              {userAddress
                ? "You haven't created any campaigns. Get started with your first confidential airdrop."
                : "Connect your wallet to see your campaigns or create a new one."}
            </p>
            <Link
              href="/create"
              className="mt-6 inline-block rounded-lg bg-violet-600 px-6 py-3 font-medium text-white transition hover:bg-violet-500"
            >
              Create Campaign
            </Link>
          </div>
        )}

        {/* Campaign list */}
        {campaigns.length > 0 && (
          <div className="mt-8 grid gap-4">
            {campaigns.map((c) => {
              const status = getStatus(c)
              const displayName =
                c.metadata?.name ||
                `${c.token.slice(0, 8)}...${c.token.slice(-6)}`

              return (
                <Link
                  key={c.address}
                  href={`/campaign/${c.address}`}
                  className="block rounded-xl border border-gray-800 bg-gray-900/50 p-5 transition hover:border-violet-500/30 hover:bg-gray-900/80"
                >
                  <div className="flex items-start justify-between flex-wrap gap-3">
                    <div className="min-w-0">
                      <h3 className="text-lg font-semibold text-white truncate">
                        {displayName}
                      </h3>
                      <div className="mt-1 flex items-center gap-3 text-xs text-gray-500">
                        <span className="font-mono">
                          {c.token.slice(0, 6)}...{c.token.slice(-4)}
                        </span>
                        <span>&middot;</span>
                        <span>{formatDate(c.deployedAt)}</span>
                      </div>
                    </div>
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${statusColor(status)}`}
                    >
                      {status}
                    </span>
                  </div>

                  <div className="mt-4 flex items-center gap-6 text-sm">
                    <div>
                      <span className="text-gray-500">Claimed: </span>
                      <span className="text-white font-medium">
                        {c.claimedCount}
                      </span>
                    </div>
                    <div>
                      <span className="text-gray-500">Ends: </span>
                      <span className="text-white font-medium">
                        {formatDate(c.endTime)}
                      </span>
                    </div>
                  </div>
                </Link>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
