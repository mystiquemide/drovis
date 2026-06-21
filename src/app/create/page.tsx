"use client"

import { useState, useCallback, useMemo, useEffect, useRef } from "react"
import { useAccount, useWalletClient, usePublicClient } from "wagmi"
import { sepolia } from "viem/chains"
import type { Address, Hex } from "viem"
import { RelayerWeb, SepoliaConfig } from "@zama-fhe/sdk"
import QRCode from "qrcode"
import Link from "next/link"
import {
  type GasEstimate,
  previewGasEstimate,
  formatGas,
  formatEth,
  formatDuration,
} from "@/lib/gas-estimate"
import {
  sendEmailClaimLink,
  generateTelegramDeepLink,
  sendDiscordWebhook,
  copyAllClaimUrls,
} from "@/lib/notifications"
import { useToast } from "@/components/ui/toast"

type Step =
  | "token"
  | "recipients"
  | "review"
  | "deploying"
  | "funding" // post-deploy: encrypt + fund + sign
  | "success"
  | "error"

interface RecipientEntry {
  address: `0x${string}`
  amount: string
}

interface ClaimUrl {
  recipient: Address
  amount: bigint
  url: string
}

// QR code cell — lazy-generates SVG data URL, caches in parent state
function QrCodeCell({
  url,
  index,
  cache,
  setCache,
}: {
  url: string
  index: number
  cache: Record<number, string>
  setCache: React.Dispatch<React.SetStateAction<Record<number, string>>>
}) {
  useEffect(() => {
    if (cache[index]) return
    QRCode.toDataURL(url, { width: 100, margin: 1 })
      .then((dataUrl) => setCache((prev) => ({ ...prev, [index]: dataUrl })))
      .catch(() => {
        /* QR generation failure is non-critical */
      })
  }, [url, index, cache, setCache])

  if (!cache[index]) {
    return (
      <div className="h-[100px] w-[100px] flex-shrink-0 flex items-center justify-center rounded bg-gray-900">
        <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-gray-600 border-t-gray-400" />
      </div>
    )
  }

  return (
    <img
      src={cache[index]}
      alt={`QR for recipient ${index + 1}`}
      className="h-[100px] w-[100px] flex-shrink-0 rounded bg-white p-1"
    />
  )
}

export default function CreateAirdropPage() {
  const { isConnected, chainId, address: userAddress } = useAccount()
  const { data: walletClient } = useWalletClient()
  const publicClient = usePublicClient()

  const [step, setStep] = useState<Step>("token")
  const [tokenAddress, setTokenAddress] = useState("")
  const [campaignName, setCampaignName] = useState("")
  const [campaignDescription, setCampaignDescription] = useState("")
  const [recipients, setRecipients] = useState<RecipientEntry[]>([])
  const [csvError, setCsvError] = useState<string | null>(null)
  const [deployError, setDeployError] = useState<string | null>(null)
  const [deployPhase, setDeployPhase] = useState<"preparing" | "deploying">("preparing")
  const [deployedAddress, setDeployedAddress] = useState<Address | null>(null)
  const [txHash, setTxHash] = useState<Hex | null>(null)
  const [fundProgress, setFundProgress] = useState({ done: 0, total: 0 })
  const [fundError, setFundError] = useState<string | null>(null)
  const [claimUrls, setClaimUrls] = useState<ClaimUrl[]>([])

  // ── Verifiable Sum state ────────────────────────────────────────────────
  const [verifying, setVerifying] = useState(false)
  const [verifyTxHash, setVerifyTxHash] = useState<string | null>(null)
  const [verifyResult, setVerifyResult] = useState<
    "verified" | "pending" | null
  >(null)
  const [verifyError, setVerifyError] = useState<string | null>(null)

  // Captured at deploy time for reuse during fund step
  const [deploySalt, setDeploySalt] = useState<Hex | null>(null)
  const [deployParams, setDeployParams] = useState<{
    token: `0x${string}`
    startTimestamp: number
    endTimestamp: number
    canExtendClaimWindow: boolean
    admin: Address
  } | null>(null)

  // QR code toggle
  const [showQrCodes, setShowQrCodes] = useState(false)
  // QR code cache: recipient index -> SVG data URL
  const [qrCache, setQrCache] = useState<Record<number, string>>({})

  // Per-recipient email state
  const [recipientEmails, setRecipientEmails] = useState<Record<number, string>>(
    {},
  )
  const [emailSendStatus, setEmailSendStatus] = useState<
    Record<number, "idle" | "sending" | "sent" | "error">
  >({})
  const [copyAllFeedback, setCopyAllFeedback] = useState<string | null>(null)

  // Per-recipient status tracking
  type RecipientPhase = "encrypting" | "funding" | "signing" | "done"
  const [recipientStatuses, setRecipientStatuses] = useState<
    { phase: RecipientPhase; startTime: number }[]
  >([])
  const fundStartTimeRef = useRef<number>(0)

  const { toast } = useToast()

  // ── Gas estimate state ─────────────────────────────────────────────────
  const [gasEstimate, setGasEstimate] = useState<GasEstimate | null>(null)
  const [gasEstimating, setGasEstimating] = useState(false)

  // Compute gas estimate when entering review step
  useEffect(() => {
    if (step !== "review" || !publicClient || !tokenAddress || !userAddress)
      return
    if (recipients.length === 0) return

    let cancelled = false
    setGasEstimating(true)

    ;(async () => {
      try {
        // Generate deploy salt once and reuse for gas estimate + actual deploy
        const salt =
          deploySalt ??
          (() => {
            const s = ("0x" +
              Date.now().toString(16).padStart(64, "0")) as Hex
            if (!cancelled) setDeploySalt(s)
            return s
          })()
        const now = Math.floor(Date.now() / 1000)
        const params = {
          token: tokenAddress as Address,
          startTimestamp: now,
          endTimestamp: now + 90 * 24 * 60 * 60,
          canExtendClaimWindow: true,
          admin: userAddress,
        }

        // Fetch the default gas fee from the factory for cost calculation
        const { createConfidentialAirdropFactoryClient } = await import(
          "@tokenops/sdk/fhe-airdrop"
        )
        const factory = createConfidentialAirdropFactoryClient({
          publicClient,
        })
        const gasFee = await factory.defaultGasFee()

        if (cancelled) return

        const estimate = await previewGasEstimate(
          publicClient,
          params,
          salt,
          userAddress,
          gasFee,
          recipients.length,
        )
        if (!cancelled) setGasEstimate(estimate)
      } catch {
        // Estimation failure is non-blocking; we just don't show the panel
      } finally {
        if (!cancelled) setGasEstimating(false)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [step, publicClient, tokenAddress, userAddress, recipients.length, deploySalt])

  // Browser-side FHE relayer — created once, lives for the session
  const relayer = useMemo(() => {
    if (typeof window === "undefined") return null
    return new RelayerWeb({
      transports: { [SepoliaConfig.chainId]: { ...SepoliaConfig } },
      getChainId: () => Promise.resolve(sepolia.id),
    })
  }, [])

  // Cleanup on unmount
  useEffect(() => {
    return () => { relayer?.terminate() }
  }, [relayer])

  const parseCSV = useCallback((text: string): RecipientEntry[] | string => {
    const lines = text.trim().split("\n").filter(Boolean)
    if (lines.length === 0) return "CSV is empty"

    const entries: RecipientEntry[] = []
    for (let i = 0; i < lines.length; i++) {
      const parts = lines[i].split(",").map((s) => s.trim())
      if (parts.length < 2) return `Line ${i + 1}: expected "address,amount"`

      // Strip surrounding double quotes from each field (CSV quote handling)
      const addr = parts[0].replace(/^"|"$/g, "")
      const amt = parts[1].replace(/^"|"$/g, "")

      if (!addr.startsWith("0x") || addr.length !== 42)
        return `Line ${i + 1}: invalid address "${addr}"`
      const amtNum = Number(amt)
      if (isNaN(amtNum) || amtNum <= 0 || !Number.isInteger(amtNum))
        return `Line ${i + 1}: amount must be a positive integer (no decimals) "${amt}"`

      entries.push({ address: addr as `0x${string}`, amount: amt })
    }
    return entries
  }, [])

  const totalAmount = recipients.reduce(
    (sum, r) => sum + BigInt(r.amount),
    BigInt(0),
  )

  const handleFileUpload = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      const result = parseCSV(e.target.value)
      if (typeof result === "string") {
        setCsvError(result)
        setRecipients([])
      } else {
        setCsvError(null)
        setRecipients(result)
      }
    },
    [parseCSV],
  )

  // ─── Step: Deploy clone ─────────────────────────────────────────────────

  const handleDeploy = useCallback(async () => {
    if (!tokenAddress || recipients.length === 0) return
    if (chainId !== sepolia.id) {
      setDeployError("Switch to Sepolia before deploying")
      setStep("error")
      return
    }
    if (!walletClient || !publicClient) {
      setDeployError("Wallet not connected")
      setStep("error")
      return
    }

    setStep("deploying")
    setDeployPhase("preparing")
    setDeployError(null)

    try {
      const { createConfidentialAirdropFactoryClient } = await import(
        "@tokenops/sdk/fhe-airdrop"
      )

      setDeployPhase("deploying")

      const factory = createConfidentialAirdropFactoryClient({
        publicClient,
        walletClient,
      })

      const userSalt = (deploySalt ??
        `0x${Date.now().toString(16).padStart(64, "0")}`) as Hex
      const now = Math.floor(Date.now() / 1000)
      const params = {
        token: tokenAddress as `0x${string}`,
        startTimestamp: now,
        endTimestamp: now + 90 * 24 * 60 * 60,
        canExtendClaimWindow: true,
        admin: walletClient.account.address,
      }

      const { airdrop, hash: deployHash } =
        await factory.createConfidentialAirdrop({
          params,
          userSalt,
        })

      setDeployedAddress(airdrop)
      setTxHash(deployHash)
      // Capture for funding step — must match exactly
      setDeploySalt(userSalt)
      setDeployParams(params)
      // Auto-advance to funding step
      setStep("funding")
      toast("Airdrop contract deployed. Now funding recipients...", "success")
    } catch (err) {
      setDeployError(
        err instanceof Error ? err.message : "Deployment failed",
      )
      setStep("error")
    }
  }, [
    tokenAddress,
    recipients,
    walletClient,
    publicClient,
    chainId,
  ])

  // ─── Step: Fund + Sign (post-deploy) ─────────────────────────────────────

  const handleFundAndSign = useCallback(async () => {
    if (!deployedAddress || !walletClient || !publicClient || !relayer) return
    if (recipients.length === 0) return
    if (!deploySalt || !deployParams) return // guard: must have deploy params

    setFundProgress({ done: 0, total: recipients.length })
    setFundError(null)

    // Initialize per-recipient statuses
    const initialStatuses = recipients.map(() => ({
      phase: "encrypting" as RecipientPhase,
      startTime: Date.now(),
    }))
    setRecipientStatuses(initialStatuses)
    fundStartTimeRef.current = Date.now()

    try {
      const {
        createConfidentialAirdropFactoryClient,
        encryptUint64,
        signClaimAuthorization,
      } = await import("@tokenops/sdk/fhe-airdrop")

      const factory = createConfidentialAirdropFactoryClient({
        publicClient,
        walletClient,
        encryptor: relayer,
      })

      const defaultGasFee = await factory.defaultGasFee()

      const urls: ClaimUrl[] = []
      // Clone to mutable array for batched state updates
      const statuses = [...initialStatuses]

      const updatePhase = (idx: number, phase: RecipientPhase) => {
        statuses[idx] = { phase, startTime: Date.now() }
        setRecipientStatuses([...statuses])
      }

      for (let i = 0; i < recipients.length; i++) {
        const r = recipients[i]
        const amount = BigInt(r.amount)

        // 1. Encrypt amount bound to recipient
        updatePhase(i, "encrypting")
        const encrypted = await encryptUint64({
          encryptor: relayer,
          contractAddress: deployedAddress,
          userAddress: r.address, // ← recipient, not admin
          value: amount,
        })

        // 2. Fund the airdrop clone with this encrypted allocation
        // Uses captured deploySalt + deployParams — must match deployment exactly
        updatePhase(i, "funding")
        await factory.fundConfidentialAirdrop({
          token: deployParams.token,
          params: deployParams,
          userSalt: deploySalt,
          deployer: deployParams.admin,
          gasFee: defaultGasFee,
          encryptedInput: encrypted,
        })

        // 3. Sign EIP-712 claim authorization
        updatePhase(i, "signing")
        const signature = await signClaimAuthorization({
          walletClient,
          airdropAddress: deployedAddress,
          recipient: r.address,
          encryptedAmountHandle: encrypted.handle,
        })

        // 4. Build claim URL
        const url = new URL(
          `${window.location.origin}/claim/${deployedAddress}`,
        )
        url.searchParams.set("handle", encrypted.handle)
        url.searchParams.set("proof", encrypted.inputProof)
        url.searchParams.set("signature", signature)

        urls.push({
          recipient: r.address,
          amount,
          url: url.toString(),
        })

        updatePhase(i, "done")
        setFundProgress({ done: i + 1, total: recipients.length })
      }

      setClaimUrls(urls)

      // Save campaign metadata (name + description) for branding
      if (campaignName && deployedAddress) {
        try {
          await fetch("/api/metadata", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              airdropAddress: deployedAddress,
              name: campaignName,
              description: campaignDescription,
            }),
          })
        } catch {
          // Non-critical: metadata save failure should not block the UX
          console.warn("Failed to save campaign metadata")
        }
      }

      setStep("success")
      toast("Airdrop ready! Campaign is live on Sepolia.", "success")
    } catch (err) {
      setFundError(
        err instanceof Error ? err.message : "Funding failed",
      )
      setStep("error")
    }
  }, [
    deployedAddress,
    walletClient,
    publicClient,
    relayer,
    recipients,
    deploySalt,
    deployParams,
  ])

  // ─── Verifiable Sum: encrypt total + call API ────────────────────────────

  const handleVerifySum = useCallback(async () => {
    if (!deployedAddress || !relayer || claimUrls.length === 0) return

    setVerifying(true)
    setVerifyError(null)
    setVerifyResult(null)
    setVerifyTxHash(null)

    try {
      // 1. Encrypt the plaintext total amount into an euint64 handle
      const { encryptUint64 } = await import(
        "@tokenops/sdk/fhe-airdrop"
      )

      const encryptedTotal = await encryptUint64({
        encryptor: relayer,
        contractAddress: deployedAddress,
        userAddress: deployedAddress, // total is bound to the airdrop itself
        value: totalAmount,
      })

      // 2. Collect all encrypted handles from claim URLs
      const handles = claimUrls.map((cu) => {
        const params = new URL(cu.url).searchParams
        return params.get("handle") as string
      })

      // 3. Call the verify-sum API
      const res = await fetch("/api/verify-sum", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          airdropAddress: deployedAddress,
          handles,
          totalFunded: encryptedTotal.handle,
        }),
      })

      const json = await res.json()

      if (!res.ok) {
        // If the contract hasn't been deployed yet, show pending state
        if (res.status === 503) {
          setVerifyResult("pending")
          setVerifyError(json.error)
          return
        }
        throw new Error(json.error || "Verification failed")
      }

      setVerifyResult(json.verified ? "verified" : "pending")
      setVerifyTxHash(json.txHash)
    } catch (err) {
      setVerifyError(
        err instanceof Error ? err.message : "Verification failed",
      )
      setVerifyResult("pending")
    } finally {
      setVerifying(false)
    }
  }, [deployedAddress, relayer, claimUrls, totalAmount])

  // ─── Share helpers ────────────────────────────────────────────────────────

  const handleCopyAll = useCallback(async () => {
    const urls = claimUrls.map((cu) => cu.url)
    const ok = await copyAllClaimUrls(urls)
    if (ok) {
      setCopyAllFeedback(`Copied ${urls.length} link${urls.length !== 1 ? "s" : ""}!`)
      setTimeout(() => setCopyAllFeedback(null), 2500)
    } else {
      setCopyAllFeedback("Clipboard access denied")
      setTimeout(() => setCopyAllFeedback(null), 2500)
    }
  }, [claimUrls])

  const handleSendEmail = useCallback(
    async (index: number, email: string) => {
      if (!email) return
      const cu = claimUrls[index]
      if (!cu) return

      setEmailSendStatus((prev) => ({ ...prev, [index]: "sending" }))
      try {
        const result = await sendEmailClaimLink(
          email,
          cu.url,
          campaignName || "Drovis Airdrop",
        )
        setEmailSendStatus((prev) => ({
          ...prev,
          [index]: result.ok ? "sent" : "error",
        }))
      } catch {
        setEmailSendStatus((prev) => ({ ...prev, [index]: "error" }))
      }

      // Reset after 4 seconds so the user can send again
      setTimeout(() => {
        setEmailSendStatus((prev) => {
          const next = { ...prev }
          delete next[index]
          return next
        })
      }, 4000)
    },
    [claimUrls, campaignName],
  )

  const handleTelegramShare = useCallback(() => {
    if (claimUrls.length === 0) return
    // Share the first claim URL via Telegram deep link
    const link = generateTelegramDeepLink(
      claimUrls[0].url,
      campaignName || "Drovis Airdrop",
    )
    window.open(link, "_blank")
  }, [claimUrls, campaignName])

  const handleDiscordShare = useCallback(async () => {
    if (claimUrls.length === 0) return
    await sendDiscordWebhook(
      claimUrls[0].url,
      campaignName || "Drovis Airdrop",
    )
  }, [claimUrls, campaignName])

  // ─── Render ──────────────────────────────────────────────────────────────

  if (!isConnected) {
    return (
      <div className="mx-auto max-w-2xl px-4 pt-32 text-center">
        <h1 className="text-3xl font-bold text-white">Create Airdrop</h1>
        <p className="mt-4 text-gray-400">
          Connect your wallet to get started.
        </p>
      </div>
    )
  }

  if (chainId !== sepolia.id) {
    return (
      <div className="mx-auto max-w-2xl px-4 pt-32 text-center">
        <h1 className="text-3xl font-bold text-white">Wrong Network</h1>
        <p className="mt-4 text-gray-400">
          Switch to Sepolia in your wallet to continue.
        </p>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-2xl px-4 pt-24 pb-20">
      <h1 className="text-3xl font-bold text-white">
        Create Confidential Airdrop
      </h1>

      {/* Step indicators */}
      <div className="mt-8 flex gap-2">
        {(["token", "recipients", "review"] as Step[]).map((s) => (
          <div
            key={s}
            className={`h-1 flex-1 rounded-full ${
              step === s
                ? "bg-violet-500"
                : step === "deploying" || step === "funding"
                  ? "bg-amber-500"
                  : step === "success"
                    ? "bg-emerald-500"
                    : "bg-gray-700"
            }`}
          />
        ))}
      </div>

      <div className="mt-8 space-y-6">
        {/* Step: Token */}
        {step === "token" && (
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-300">
                Campaign Name
              </label>
              <input
                type="text"
                value={campaignName}
                onChange={(e) => setCampaignName(e.target.value)}
                placeholder="Team Token Distribution Q3"
                className="mt-1 w-full rounded-lg border border-gray-700 bg-gray-900 px-4 py-3 text-white placeholder:text-gray-500 focus:border-violet-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-300">
                Description (optional)
              </label>
              <textarea
                rows={3}
                value={campaignDescription}
                onChange={(e) => setCampaignDescription(e.target.value)}
                placeholder="Describe your campaign for recipients..."
                className="mt-1 w-full rounded-lg border border-gray-700 bg-gray-900 px-4 py-3 text-sm text-white placeholder:text-gray-500 focus:border-violet-500 focus:outline-none resize-none"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-300">
                ERC-7984 Token Address
              </label>
              <input
                type="text"
                value={tokenAddress}
                onChange={(e) => setTokenAddress(e.target.value)}
                placeholder="0x..."
                className="mt-1 w-full rounded-lg border border-gray-700 bg-gray-900 px-4 py-3 font-mono text-sm text-white placeholder:text-gray-500 focus:border-violet-500 focus:outline-none"
              />
              <p className="mt-1 text-xs text-gray-500">
                Confidential ERC-7984 token on Sepolia
              </p>
            </div>
            <button
              disabled={!campaignName || !tokenAddress}
              onClick={() => setStep("recipients")}
              className="w-full rounded-lg bg-violet-600 px-4 py-3 font-medium text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Next: Add Recipients
            </button>
          </div>
        )}

        {/* Step: Recipients */}
        {step === "recipients" && (
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-300">
                Recipient List (CSV)
              </label>
              <p className="text-xs text-gray-500">
                Format: address,amount — one per line
              </p>
              <textarea
                rows={8}
                onChange={handleFileUpload}
                placeholder={
                  "0x1234567890abcdef1234567890abcdef12345678,1000\n0xabcdef1234567890abcdef1234567890abcdef12,500"
                }
                className="mt-2 w-full rounded-lg border border-gray-700 bg-gray-900 px-4 py-3 font-mono text-sm text-white placeholder:text-gray-500 focus:border-violet-500 focus:outline-none"
              />
              {csvError && (
                <p className="mt-2 text-sm text-red-400">{csvError}</p>
              )}
              {recipients.length > 0 && !csvError && (
                <p className="mt-2 text-sm text-emerald-400">
                  {recipients.length} recipient
                  {recipients.length !== 1 && "s"} parsed
                </p>
              )}
            </div>
            <div className="flex gap-3">
              <button
                onClick={() => setStep("token")}
                className="rounded-lg border border-gray-700 px-4 py-3 text-sm text-gray-300 transition hover:bg-gray-800"
              >
                Back
              </button>
              <button
                disabled={recipients.length === 0 || !!csvError}
                onClick={() => setStep("review")}
                className="flex-1 rounded-lg bg-violet-600 px-4 py-3 font-medium text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Next: Review
              </button>
            </div>
          </div>
        )}

        {/* Step: Review */}
        {step === "review" && (
          <div className="space-y-4">
            <div className="rounded-xl border border-gray-800 bg-gray-900/50 p-6">
              {campaignName && (
                <h3 className="text-lg font-semibold text-white">
                  {campaignName}
                </h3>
              )}
              <div className="mt-4 space-y-2 text-sm text-gray-400">
                <p>
                  Token:{" "}
                  <span className="font-mono text-gray-300">
                    {tokenAddress}
                  </span>
                </p>
                <p>
                  Recipients:{" "}
                  <span className="text-white">{recipients.length}</span>
                </p>
                <p>
                  Total:{" "}
                  <span className="text-white">
                    {totalAmount.toLocaleString()}
                  </span>
                </p>
              </div>
              <div className="mt-4 rounded-lg border border-violet-500/20 bg-violet-500/5 p-3">
                <p className="text-xs text-violet-300">
                  All amounts encrypted onchain via FHE. Each recipient's
                  allocation is signed with EIP-712. Real claim URLs are
                  generated after deployment.
                </p>
              </div>

              {/* Gas estimate */}
              {gasEstimating && (
                <div className="mt-4 rounded-lg border border-gray-700 bg-gray-900/50 p-3 flex items-center gap-3">
                  <div className="h-4 w-4 animate-spin rounded-full border-2 border-gray-600 border-t-violet-400" />
                  <p className="text-xs text-gray-400">
                    Estimating gas...
                  </p>
                </div>
              )}
              {!gasEstimating && gasEstimate && (
                <div className="mt-4 rounded-lg border border-gray-700 bg-gray-900/50 p-4 space-y-2">
                  <h4 className="text-sm font-medium text-gray-300">
                    Estimated Cost
                  </h4>
                  <div className="space-y-1 text-xs text-gray-400">
                    <p>
                      Gas:{" "}
                      <span className="text-white font-mono">
                        ~{formatEth(gasEstimate.totalEth)} ETH
                      </span>
                    </p>
                    <p>
                      Time:{" "}
                      <span className="text-white">
                        ~{formatDuration(gasEstimate.estimatedTimeSeconds)}
                      </span>
                    </p>
                    <p className="text-gray-500">
                      {gasEstimate.transactions.deploy} deploy +{" "}
                      {gasEstimate.transactions.fund} fund transaction
                      {gasEstimate.transactions.fund !== 1 && "s"}
                      {" "}(+ {gasEstimate.transactions.sign} off-chain signature
                      {gasEstimate.transactions.sign !== 1 && "s"})
                    </p>
                  </div>
                  {recipients.length > 20 && (
                    <div className="rounded-md border border-amber-500/20 bg-amber-500/5 p-2">
                      <p className="text-xs text-amber-300">
                        Large campaigns take longer. Consider batching your
                        recipients into smaller groups for a smoother
                        experience.
                      </p>
                    </div>
                  )}
                </div>
              )}
              {!gasEstimating && !gasEstimate && (
                <div className="mt-4 rounded-lg border border-gray-700 bg-gray-900/50 p-3">
                  <p className="text-xs text-gray-500">
                    Gas estimation unavailable. Costs will be shown in your
                    wallet before each transaction.
                  </p>
                </div>
              )}
            </div>
            <div className="flex gap-3">
              <button
                onClick={() => setStep("recipients")}
                className="rounded-lg border border-gray-700 px-4 py-3 text-sm text-gray-300 transition hover:bg-gray-800"
              >
                Back
              </button>
              <button
                onClick={handleDeploy}
                className="flex-1 rounded-lg bg-violet-600 px-4 py-3 font-medium text-white transition hover:bg-violet-500"
              >
                Deploy to Sepolia
              </button>
            </div>
          </div>
        )}

        {/* Step: Deploying */}
        {step === "deploying" && (
          <div className="flex flex-col items-center gap-4 py-12">
            <div className="h-12 w-12 animate-spin rounded-full border-4 border-violet-500/20 border-t-violet-500" />
            <p className="text-gray-400">
              {deployPhase === "preparing"
                ? "Preparing SDK..."
                : "Deploying confidential airdrop to Sepolia..."}
            </p>
            {deployPhase === "deploying" && (
              <p className="text-xs text-gray-500">
                Confirm the transaction in your wallet
              </p>
            )}
          </div>
        )}

        {/* Step: Funding (post-deploy) */}
        {step === "funding" && deployedAddress && (
          <div className="space-y-4">
            <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-6">
              <h3 className="text-lg font-semibold text-amber-400 text-center">
                Encrypting + Funding + Signing
              </h3>
              <p className="mt-2 text-sm text-gray-400 text-center">
                FHE encryption via Zama relayer, onchain funding, and EIP-712
                signing for each recipient.
              </p>
              <div className="mt-4">
                <div className="h-2 w-full rounded-full bg-gray-800">
                  <div
                    className="h-2 rounded-full bg-amber-500 transition-all"
                    style={{
                      width: `${fundProgress.total > 0 ? (fundProgress.done / fundProgress.total) * 100 : 0}%`,
                    }}
                  />
                </div>
                <p className="mt-2 text-sm text-gray-400 text-center">
                  Recipient {fundProgress.done} of {fundProgress.total}
                  {fundProgress.done > 0 && fundStartTimeRef.current > 0 && (() => {
                    const elapsed = (Date.now() - fundStartTimeRef.current) / 1000
                    const rate = fundProgress.done / elapsed
                    const remaining = rate > 0 ? ((fundProgress.total - fundProgress.done) / rate) : 0
                    if (remaining <= 0) return null
                    const mins = Math.floor(remaining / 60)
                    const secs = Math.ceil(remaining % 60)
                    return (
                      <span className="text-gray-500">
                        {" "}-- ETA: {mins > 0 ? `${mins}m ` : ""}{secs}s
                      </span>
                    )
                  })()}
                </p>
              </div>

              {/* Per-recipient status list */}
              {recipientStatuses.length > 0 && (
                <div className="mt-4 max-h-64 overflow-y-auto space-y-1">
                  {recipientStatuses.map((rs, i) => {
                    const phaseLabel =
                      rs.phase === "encrypting"
                        ? "Encrypting..."
                        : rs.phase === "funding"
                          ? "Funding..."
                          : rs.phase === "signing"
                            ? "Signing..."
                            : "Done"
                    const phaseColor =
                      rs.phase === "encrypting"
                        ? "text-violet-400"
                        : rs.phase === "funding"
                          ? "text-amber-400"
                          : rs.phase === "signing"
                            ? "text-blue-400"
                            : "text-emerald-400"
                    const isCurrent = i === fundProgress.done && rs.phase !== "done"
                    return (
                      <div
                        key={i}
                        className={`flex items-center gap-2 rounded px-2 py-1 text-xs ${
                          isCurrent ? "bg-amber-500/10" : ""
                        }`}
                      >
                        {rs.phase !== "done" && (
                          <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" />
                        )}
                        {rs.phase === "done" && (
                          <span className="text-emerald-400">&#10003;</span>
                        )}
                        <span className="text-gray-400 font-mono w-8 text-right">
                          #{i + 1}
                        </span>
                        <span className="font-mono text-gray-500 truncate flex-1">
                          {recipients[i]?.address.slice(0, 10)}...
                        </span>
                        <span className={phaseColor}>{phaseLabel}</span>
                      </div>
                    )
                  })}
                </div>
              )}

              <p className="mt-3 text-xs text-gray-500 text-center">
                Confirm each funding transaction + signing prompt in your wallet
              </p>
            </div>
          </div>
        )}

        {/* Step: Success */}
        {step === "success" && deployedAddress && (
          <div className="space-y-4">
            <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-6 text-center">
              <h3 className="text-xl font-semibold text-emerald-400">
                Airdrop Deployed & Funded
              </h3>
              <p className="mt-2 text-sm text-gray-400">
                Campaign is live on Sepolia with{" "}
                {claimUrls.length} funded recipient
                {claimUrls.length !== 1 && "s"}
              </p>
              <div className="mt-4 space-y-2 text-left text-sm">
                <p className="text-gray-400">
                  Contract:{" "}
                  <span className="font-mono text-gray-300 break-all">
                    {deployedAddress}
                  </span>
                </p>
                {txHash && (
                  <p className="text-gray-400">
                    TX:{" "}
                    <a
                      href={`https://sepolia.etherscan.io/tx/${txHash}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-mono text-violet-400 break-all underline"
                    >
                      {txHash}
                    </a>
                  </p>
                )}
              </div>
            </div>

            {/* Claim URLs */}
            {claimUrls.length > 0 && (
              <div className="rounded-xl border border-gray-800 bg-gray-900/50 p-6">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <h4 className="font-semibold text-white">
                    Claim URLs ({claimUrls.length})
                  </h4>
                  <div className="flex gap-2">
                    <button
                      onClick={() => setShowQrCodes(!showQrCodes)}
                      className="rounded-lg border border-gray-700 px-3 py-1.5 text-xs text-gray-300 transition hover:bg-gray-800"
                    >
                      {showQrCodes ? "Hide QR Codes" : "Show QR Codes"}
                    </button>
                    <button
                      onClick={() => {
                        // Build CSV: address,amount,claim_url
                        const header = "address,amount,claim_url"
                        const rows = claimUrls.map(
                          (cu) =>
                            `"${cu.recipient}","${cu.amount.toString()}","${cu.url}"`,
                        )
                        const csv = [header, ...rows].join("\n")
                        const blob = new Blob([csv], {
                          type: "text/csv;charset=utf-8",
                        })
                        const safeName = (campaignName || "campaign")
                          .replace(/[^a-zA-Z0-9_-]/g, "_")
                          .slice(0, 60)
                        const filename = `drovis-${safeName}-claims.csv`
                        const a = document.createElement("a")
                        a.href = URL.createObjectURL(blob)
                        a.download = filename
                        a.click()
                        URL.revokeObjectURL(a.href)
                      }}
                      className="rounded-lg border border-violet-500/30 bg-violet-500/10 px-3 py-1.5 text-xs text-violet-300 transition hover:bg-violet-500/20"
                    >
                      Download CSV
                    </button>
                    <button
                      onClick={handleCopyAll}
                      className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-300 transition hover:bg-emerald-500/20"
                    >
                      Copy All Links
                    </button>
                    <button
                      onClick={handleTelegramShare}
                      className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-xs text-sky-300 transition hover:bg-sky-500/20"
                    >
                      Telegram
                    </button>
                    <button
                      onClick={handleDiscordShare}
                      className="rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-3 py-1.5 text-xs text-indigo-300 transition hover:bg-indigo-500/20"
                    >
                      Discord
                    </button>
                  </div>
                </div>
                <p className="mt-2 text-xs text-gray-500">
                  Share these with each recipient. They are pre-signed and ready
                  to claim.
                </p>
                {copyAllFeedback && (
                  <p className="mt-1 text-xs text-emerald-400">
                    {copyAllFeedback}
                  </p>
                )}
                <div className="mt-3 space-y-2">
                  {claimUrls.map((cu, i) => (
                    <div
                      key={i}
                      className="rounded-lg bg-gray-950 p-3 space-y-2"
                    >
                      <div className="flex gap-3">
                        <div className="flex-1 min-w-0 space-y-1">
                          <p className="font-mono text-xs text-gray-400 truncate">
                            {cu.recipient}
                          </p>
                          <p className="text-xs text-gray-500">
                            Amount: {cu.amount.toLocaleString()}
                          </p>
                          <button
                            onClick={() =>
                              navigator.clipboard.writeText(cu.url)
                            }
                            className="text-xs text-violet-400 break-all text-left hover:text-violet-300 transition"
                          >
                            {cu.url.length > 80
                              ? cu.url.slice(0, 80) + "..."
                              : cu.url}
                          </button>
                          <p className="text-[10px] text-gray-600">
                            Click to copy
                          </p>
                        </div>
                        {showQrCodes && (
                          <QrCodeCell
                            url={cu.url}
                            index={i}
                            cache={qrCache}
                            setCache={setQrCache}
                          />
                        )}
                      </div>
                      {/* Email notification row */}
                      <div className="flex gap-2 items-center">
                        <input
                          type="email"
                          placeholder="recipient@example.com"
                          value={recipientEmails[i] || ""}
                          onChange={(e) =>
                            setRecipientEmails((prev) => ({
                              ...prev,
                              [i]: e.target.value,
                            }))
                          }
                          className="flex-1 rounded border border-gray-700 bg-gray-900 px-2 py-1.5 text-xs text-white placeholder:text-gray-500 focus:border-violet-500 focus:outline-none"
                        />
                        <button
                          onClick={() =>
                            handleSendEmail(i, recipientEmails[i] || "")
                          }
                          disabled={
                            !recipientEmails[i] ||
                            emailSendStatus[i] === "sending"
                          }
                          className="rounded bg-violet-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {emailSendStatus[i] === "sending"
                            ? "Sending..."
                            : emailSendStatus[i] === "sent"
                              ? "Sent!"
                              : emailSendStatus[i] === "error"
                                ? "Retry"
                                : "Send"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Verify Allocation Sum */}
            {claimUrls.length > 0 && (
              <div className="rounded-xl border border-violet-500/20 bg-violet-500/5 p-6">
                <h4 className="font-semibold text-white">
                  Verify Allocation Sum
                </h4>
                <p className="mt-2 text-xs text-gray-500">
                  Verifies that the sum of all encrypted allocations equals the
                  total funded amount using FHE homomorphic addition. No
                  individual amounts are revealed.
                </p>

                {!verifyResult && !verifying && !verifyError && (
                  <button
                    onClick={handleVerifySum}
                    className="mt-4 w-full rounded-lg bg-violet-600 px-4 py-3 font-medium text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Verify Allocation Sum
                  </button>
                )}

                {verifying && (
                  <div className="mt-4 flex items-center gap-3 text-sm text-gray-400">
                    <div className="h-5 w-5 animate-spin rounded-full border-2 border-violet-500/20 border-t-violet-500" />
                    Encrypting total + submitting verification...
                  </div>
                )}

                {verifyResult === "verified" && (
                  <div className="mt-4 rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-4">
                    <p className="text-sm font-medium text-emerald-400">
                      Allocations verified -- sum matches total
                    </p>
                    {verifyTxHash && (
                      <a
                        href={`https://sepolia.etherscan.io/tx/${verifyTxHash}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1 inline-block font-mono text-xs text-violet-400 break-all underline"
                      >
                        {verifyTxHash}
                      </a>
                    )}
                  </div>
                )}

                {verifyResult === "pending" && (
                  <div className="mt-4 rounded-lg border border-amber-500/20 bg-amber-500/5 p-4">
                    <p className="text-sm font-medium text-amber-400">
                      Verification pending
                    </p>
                    {verifyError && (
                      <p className="mt-1 text-xs text-gray-500 break-all">
                        {verifyError}
                      </p>
                    )}
                    <button
                      onClick={handleVerifySum}
                      className="mt-3 text-xs text-violet-400 hover:text-violet-300 transition"
                    >
                      Retry verification
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="flex gap-3">
              <Link
                href={`/campaign/${deployedAddress}`}
                className="flex-1 rounded-lg bg-violet-600 px-4 py-3 text-center text-sm font-medium text-white transition hover:bg-violet-500"
              >
                Manage Campaign
              </Link>
              <button
                onClick={() => {
                  setStep("token")
                  setTokenAddress("")
                  setCampaignName("")
                  setCampaignDescription("")
                  setRecipients([])
                  setDeployedAddress(null)
                  setTxHash(null)
                  setClaimUrls([])
                  setFundProgress({ done: 0, total: 0 })
                  setDeploySalt(null)
                  setDeployParams(null)
                  setVerifying(false)
                  setVerifyResult(null)
                  setVerifyTxHash(null)
                  setVerifyError(null)
                  setShowQrCodes(false)
                  setQrCache({})
                  setRecipientStatuses([])
                }}
                className="rounded-lg border border-gray-700 px-4 py-3 text-sm text-gray-300 transition hover:bg-gray-800"
              >
                Create Another
              </button>
            </div>
          </div>
        )}

        {/* Step: Error */}
        {step === "error" && (
          <div className="space-y-4">
            <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-6 text-center">
              <h3 className="text-xl font-semibold text-red-400">
                {deployError ? "Deployment Failed" : "Funding Failed"}
              </h3>
              <p className="mt-2 text-sm text-gray-400">
                {deployError || fundError}
              </p>
            </div>
            {!deployError && fundError && (
              <p className="text-xs text-amber-400 text-center">
                This will re-process all recipients from the beginning. Already-funded recipients will be re-funded.
              </p>
            )}
            <button
              onClick={() =>
                setStep(deployError ? "review" : "funding")
              }
              className="w-full rounded-lg bg-violet-600 px-4 py-3 font-medium text-white transition hover:bg-violet-500"
            >
              Try Again
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
