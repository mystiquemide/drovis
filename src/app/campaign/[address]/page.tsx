"use client"

import { Suspense, useState, useEffect, useCallback } from "react"
import { useParams } from "next/navigation"
import { useAccount, useWalletClient, usePublicClient } from "wagmi"
import { sepolia } from "viem/chains"
import type { Address } from "viem"
import Link from "next/link"

type AdminAction =
  | "idle"
  | "extending"
  | "pausing"
  | "resuming"
  | "withdrawing"
  | "withdrawingOther"
  | "success"
  | "error"

interface CampaignData {
  address: string
  token: string
  admin: string
  creator: string
  startTime: number
  endTime: number
  canExtendClaimWindow: boolean
  deployedAt: number
  totalFunded: string
  claimedCount: number
  metadata: { name: string; description: string } | null
}

function formatDate(ts: number): string {
  return new Date(ts * 1000).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  })
}

function CampaignContent() {
  const params = useParams()
  const campaignAddress = params.address as Address

  const { isConnected, chainId, address: userAddress } = useAccount()
  const { data: walletClient } = useWalletClient()
  const publicClient = usePublicClient()

  const [campaign, setCampaign] = useState<CampaignData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [timeLeft, setTimeLeft] = useState("")
  const [actionState, setActionState] = useState<AdminAction>("idle")
  const [actionTxHash, setActionTxHash] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [otherTokenAddress, setOtherTokenAddress] = useState("")

  // Fetch campaign data
  useEffect(() => {
    const fetchData = async () => {
      try {
        setLoading(true)
        const res = await fetch(`/api/campaigns/${campaignAddress}`)
        if (!res.ok) {
          const data = await res.json()
          throw new Error(data.error || "Campaign not found")
        }
        const data = await res.json()
        setCampaign(data)
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to load campaign"
        )
      } finally {
        setLoading(false)
      }
    }
    fetchData()
  }, [campaignAddress])

  // Countdown timer, updates every minute
  useEffect(() => {
    if (!campaign) return
    const update = () => {
      const now = Math.floor(Date.now() / 1000)
      const remaining = campaign.endTime - now
      if (remaining <= 0) {
        setTimeLeft("Ended")
        return
      }
      const days = Math.floor(remaining / 86400)
      const hours = Math.floor((remaining % 86400) / 3600)
      const mins = Math.floor((remaining % 3600) / 60)
      const secs = remaining % 60
      if (days > 0) {
        setTimeLeft(`${days}d ${hours}h ${mins}m`)
      } else if (hours > 0) {
        setTimeLeft(`${hours}h ${mins}m ${secs}s`)
      } else {
        setTimeLeft(`${mins}m ${secs}s`)
      }
    }
    update()
    const interval = setInterval(update, 60000)
    return () => clearInterval(interval)
  }, [campaign])

  const isAdmin =
    userAddress &&
    campaign &&
    userAddress.toLowerCase() === campaign.admin.toLowerCase()

  const getStatus = (): { label: string; color: string } => {
    if (!campaign) return { label: "Unknown", color: "text-gray-400" }
    const now = Math.floor(Date.now() / 1000)
    if (campaign.endTime < now)
      return { label: "Ended", color: "text-red-400" }
    if (campaign.startTime > now)
      return { label: "Upcoming", color: "text-amber-400" }
    return { label: "Active", color: "text-emerald-400" }
  }

  const getClient = useCallback(async () => {
    if (!walletClient || !publicClient) return null
    const { createConfidentialAirdropClient } = await import(
      "@tokenops/sdk/fhe-airdrop"
    )
    return createConfidentialAirdropClient({
      publicClient,
      walletClient,
      address: campaignAddress,
    })
  }, [walletClient, publicClient, campaignAddress])

  // ─── Admin Actions ───────────────────────────────────────────────────────

  const handleExtendWindow = useCallback(async () => {
    if (!campaign) return
    const client = await getClient()
    if (!client) return
    setActionState("extending")
    setActionError(null)
    try {
      // extendClaimWindow takes the new endTime (unix timestamp)
      const newEndTime = campaign.endTime + 30 * 24 * 60 * 60
      const hash = await client.extendClaimWindow(newEndTime)
      setActionTxHash(hash)
      setActionState("success")
      // Optimistically update local state
      setCampaign((prev) =>
        prev ? { ...prev, endTime: newEndTime } : prev
      )
      setTimeout(() => {
        setActionState("idle")
        setActionTxHash(null)
      }, 5000)
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to extend window"
      )
      setActionState("error")
    }
  }, [campaign, getClient])

  const handlePause = useCallback(async () => {
    const client = await getClient()
    if (!client) return
    setActionState("pausing")
    setActionError(null)
    try {
      const hash = await client.setPaused(true)
      setActionTxHash(hash)
      setActionState("success")
      setTimeout(() => {
        setActionState("idle")
        setActionTxHash(null)
      }, 5000)
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to pause"
      )
      setActionState("error")
    }
  }, [getClient])

  const handleResume = useCallback(async () => {
    const client = await getClient()
    if (!client) return
    setActionState("resuming")
    setActionError(null)
    try {
      const hash = await client.setPaused(false)
      setActionTxHash(hash)
      setActionState("success")
      setTimeout(() => {
        setActionState("idle")
        setActionTxHash(null)
      }, 5000)
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to resume"
      )
      setActionState("error")
    }
  }, [getClient])

  const handleWithdraw = useCallback(async () => {
    if (!campaign) return
    const client = await getClient()
    if (!client) return
    setActionState("withdrawing")
    setActionError(null)
    try {
      // withdraw unclaimed tokens to the admin
      const hash = await client.withdraw(campaign.admin as Address)
      setActionTxHash(hash)
      setActionState("success")
      setTimeout(() => {
        setActionState("idle")
        setActionTxHash(null)
      }, 5000)
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to withdraw"
      )
      setActionState("error")
    }
  }, [campaign, getClient])

  const handleWithdrawOther = useCallback(async () => {
    if (!campaign) return
    const client = await getClient()
    if (!client) return
    setActionState("withdrawingOther")
    setActionError(null)
    try {
      const hash = await client.withdrawOtherToken(
        otherTokenAddress as Address,
        campaign.admin as Address
      )
      setActionTxHash(hash)
      setActionState("success")
      setTimeout(() => {
        setActionState("idle")
        setActionTxHash(null)
        setOtherTokenAddress("")
      }, 5000)
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : "Failed to withdraw other tokens"
      )
      setActionState("error")
    }
  }, [campaign, getClient, otherTokenAddress])

  // ─── Render: Loading ─────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="mx-auto max-w-2xl px-4 pt-32 pb-20">
        <div className="flex flex-col items-center gap-4 py-12">
          <div className="h-10 w-10 animate-spin rounded-full border-3 border-violet-500/20 border-t-violet-500" />
          <p className="text-gray-400">Loading campaign...</p>
        </div>
      </div>
    )
  }

  // ─── Render: Error ───────────────────────────────────────────────────────
  if (error) {
    return (
      <div className="mx-auto max-w-2xl px-4 pt-32 pb-20 text-center">
        <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-8">
          <h3 className="text-lg font-semibold text-red-400">Error</h3>
          <p className="mt-2 text-sm text-gray-400">{error}</p>
        </div>
        <Link
          href="/dashboard"
          className="mt-6 inline-block rounded-lg bg-violet-600 px-4 py-2 text-sm text-white transition hover:bg-violet-500"
        >
          Back to Dashboard
        </Link>
      </div>
    )
  }

  // ─── Render: Not Found ───────────────────────────────────────────────────
  if (!campaign) {
    return (
      <div className="mx-auto max-w-2xl px-4 pt-32 pb-20 text-center">
        <div className="rounded-xl border border-gray-800 bg-gray-900/50 p-8">
          <h3 className="text-lg font-semibold text-white">
            Campaign Not Found
          </h3>
          <p className="mt-2 text-sm text-gray-400">
            This campaign does not exist or has not been indexed yet.
          </p>
        </div>
        <Link
          href="/dashboard"
          className="mt-6 inline-block rounded-lg bg-violet-600 px-4 py-2 text-sm text-white transition hover:bg-violet-500"
        >
          Back to Dashboard
        </Link>
      </div>
    )
  }

  // ─── Render: Campaign ────────────────────────────────────────────────────
  const status = getStatus()
  const displayName =
    campaign.metadata?.name ||
    `${campaign.token.slice(0, 8)}...${campaign.token.slice(-6)}`

  return (
    <div className="mx-auto max-w-2xl px-4 pt-24 pb-20">
      {/* Header */}
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">{displayName}</h1>
          {campaign.metadata?.description && (
            <p className="mt-1 text-sm text-gray-400">
              {campaign.metadata.description}
            </p>
          )}
        </div>
        <span
          className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-medium bg-gray-800 ${status.color}`}
        >
          {status.label}
        </span>
      </div>

      {/* Details grid */}
      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-gray-800 bg-gray-900/50 p-4">
          <p className="text-xs text-gray-500">Token</p>
          <p className="mt-1 font-mono text-sm text-gray-300 break-all">
            {campaign.token}
          </p>
        </div>
        <div className="rounded-xl border border-gray-800 bg-gray-900/50 p-4">
          <p className="text-xs text-gray-500">Contract Address</p>
          <p className="mt-1 font-mono text-sm text-gray-300 break-all">
            {campaign.address}
          </p>
        </div>
        <div className="rounded-xl border border-gray-800 bg-gray-900/50 p-4">
          <p className="text-xs text-gray-500">Created</p>
          <p className="mt-1 text-sm text-gray-300">
            Block #{campaign.deployedAt}
          </p>
        </div>
        <div className="rounded-xl border border-gray-800 bg-gray-900/50 p-4">
          <p className="text-xs text-gray-500">Admin</p>
          <p className="mt-1 font-mono text-sm text-gray-300 break-all">
            {campaign.admin}
          </p>
        </div>
      </div>

      {/* Claim Progress */}
      <div className="mt-6 rounded-xl border border-gray-800 bg-gray-900/50 p-6">
        <h3 className="text-sm font-medium text-gray-400">
          Claim Progress
        </h3>
        <div className="mt-3 flex items-baseline gap-2">
          <span className="text-3xl font-bold text-white">
            {campaign.claimedCount}
          </span>
          <span className="text-sm text-gray-500">claims processed</span>
        </div>
        <p className="mt-1 text-xs text-gray-600">
          Total allocations are encrypted and remain confidential
        </p>
      </div>

      {/* Time Remaining */}
      <div className="mt-6 rounded-xl border border-gray-800 bg-gray-900/50 p-6">
        <h3 className="text-sm font-medium text-gray-400">
          Time Remaining
        </h3>
        <div className="mt-3 flex items-baseline gap-2">
          <span className="text-3xl font-bold text-white">{timeLeft}</span>
        </div>
        <p className="mt-1 text-xs text-gray-500">
          Claim window: {formatDate(campaign.startTime)} --{" "}
          {formatDate(campaign.endTime)}
        </p>
      </div>

      {/* Admin Actions */}
      {isAdmin && chainId === sepolia.id && (
        <div className="mt-8 rounded-xl border border-violet-500/20 bg-violet-500/5 p-6">
          <h3 className="text-sm font-semibold text-violet-400">
            Admin Actions
          </h3>
          <p className="mt-1 text-xs text-gray-500">
            Connected as admin. These actions modify the onchain campaign.
          </p>

          {/* Action feedback */}
          {actionState === "success" && (
            <div className="mt-4 rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3">
              <p className="text-sm text-emerald-400">
                Transaction successful
              </p>
              {actionTxHash && (
                <a
                  href={`https://sepolia.etherscan.io/tx/${actionTxHash}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1 inline-block font-mono text-xs text-violet-400 break-all underline"
                >
                  {actionTxHash}
                </a>
              )}
            </div>
          )}

          {actionState === "error" && (
            <div className="mt-4 rounded-lg border border-red-500/20 bg-red-500/5 p-3">
              <p className="text-sm text-red-400">{actionError}</p>
              <button
                onClick={() => setActionState("idle")}
                className="mt-2 text-xs text-gray-400 hover:text-gray-300 transition"
              >
                Dismiss
              </button>
            </div>
          )}

          <div className="mt-6 space-y-3">
            {/* Extend Claim Window */}
            {campaign.canExtendClaimWindow && (
            <div className="rounded-lg border border-gray-800 bg-gray-900/70 p-4">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <div>
                  <p className="text-sm font-medium text-white">
                    Extend Claim Window
                  </p>
                  <p className="text-xs text-gray-500">
                    Add 30 days to the claim deadline
                  </p>
                </div>
                <button
                  onClick={handleExtendWindow}
                  disabled={actionState !== "idle"}
                  className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {actionState === "extending"
                    ? "Extending..."
                    : "Extend +30d"}
                </button>
              </div>
            </div>
            )}

            {/* Pause / Resume */}
            <div className="rounded-lg border border-gray-800 bg-gray-900/70 p-4">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <div>
                  <p className="text-sm font-medium text-white">
                    Pause / Resume Claims
                  </p>
                  <p className="text-xs text-gray-500">
                    Temporarily prevent new claims or resume them
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={handlePause}
                    disabled={actionState !== "idle"}
                    className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-400 transition hover:bg-amber-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {actionState === "pausing" ? "Pausing..." : "Pause"}
                  </button>
                  <button
                    onClick={handleResume}
                    disabled={actionState !== "idle"}
                    className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-400 transition hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {actionState === "resuming"
                      ? "Resuming..."
                      : "Resume"}
                  </button>
                </div>
              </div>
            </div>

            {/* Withdraw Unclaimed Tokens */}
            <div className="rounded-lg border border-gray-800 bg-gray-900/70 p-4">
              <div className="flex items-center justify-between flex-wrap gap-3">
                <div>
                  <p className="text-sm font-medium text-white">
                    Withdraw Unclaimed Tokens
                  </p>
                  <p className="text-xs text-gray-500">
                    Recover tokens not claimed before the deadline
                  </p>
                </div>
                <button
                  onClick={handleWithdraw}
                  disabled={actionState !== "idle"}
                  className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {actionState === "withdrawing"
                    ? "Withdrawing..."
                    : "Withdraw"}
                </button>
              </div>
            </div>

            {/* Withdraw Other Tokens */}
            <div className="rounded-lg border border-gray-800 bg-gray-900/70 p-4">
              <div>
                <p className="text-sm font-medium text-white">
                  Withdraw Other Tokens
                </p>
                <p className="text-xs text-gray-500">
                  Recover tokens accidentally sent to this contract
                </p>
              </div>
              <div className="mt-3 flex gap-2">
                <input
                  type="text"
                  value={otherTokenAddress}
                  onChange={(e) => setOtherTokenAddress(e.target.value)}
                  placeholder="0x..."
                  className="flex-1 rounded-lg border border-gray-700 bg-gray-900 px-3 py-2 font-mono text-xs text-white placeholder:text-gray-500 focus:border-violet-500 focus:outline-none"
                />
                <button
                  onClick={handleWithdrawOther}
                  disabled={
                    actionState !== "idle" || !otherTokenAddress
                  }
                  className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {actionState === "withdrawingOther"
                    ? "Withdrawing..."
                    : "Withdraw"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Wrong network notice */}
      {isAdmin && chainId !== sepolia.id && (
        <div className="mt-8 rounded-xl border border-amber-500/20 bg-amber-500/5 p-4 text-center">
          <p className="text-sm text-amber-400">
            Switch to Sepolia to manage this campaign
          </p>
        </div>
      )}

      {/* Not connected */}
      {!isConnected && (
        <div className="mt-8 rounded-xl border border-gray-800 bg-gray-900/50 p-4 text-center">
          <p className="text-sm text-gray-400">
            Connect your wallet to manage campaigns
          </p>
        </div>
      )}

      {/* Back link */}
      <div className="mt-8 border-t border-gray-800 pt-6">
        <Link
          href="/dashboard"
          className="text-sm text-gray-400 hover:text-gray-300 transition"
        >
          ← Back to Dashboard
        </Link>
      </div>
    </div>
  )
}

export default function CampaignPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center pt-32">
          <div className="h-8 w-8 animate-spin rounded-full border-3 border-violet-500/20 border-t-violet-500" />
        </div>
      }
    >
      <CampaignContent />
    </Suspense>
  )
}
