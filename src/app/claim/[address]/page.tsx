"use client"

import { Suspense, useState, useCallback, useEffect, useMemo } from "react"
import { useParams, useSearchParams } from "next/navigation"
import { useAccount, useBalance, useWalletClient, usePublicClient } from "wagmi"
import { sepolia } from "viem/chains"
import type { Address, Hex } from "viem"
import type { EncryptedInput } from "@tokenops/sdk/fhe-airdrop"

type ClaimState =
  | "loading"
  | "not-eligible"
  | "eligible"
  | "decrypting"
  | "decrypted"
  | "claiming"
  | "claimed"
  | "error"

const EncryptedAmount = () => (
  <span className="font-mono text-violet-400 tracking-widest select-none">
    {"\u2022".repeat(24)}
  </span>
)

function ClaimContent() {
  const params = useParams()
  const searchParams = useSearchParams()
  const airdropAddress = params.address as Address
  const handleParam = searchParams.get("handle") as Hex | null
  const proofParam = searchParams.get("proof") as Hex | null
  const signatureParam = searchParams.get("signature") as Hex | null

  // Memoize to prevent new object reference on every render (NEW-1 fix)
  const encryptedInput: EncryptedInput | null = useMemo(
    () =>
      handleParam && proofParam
        ? ({ handle: handleParam, inputProof: proofParam } as EncryptedInput)
        : null,
    [handleParam, proofParam],
  )

  const { isConnected, chainId, address: userAddress } = useAccount()
  const { data: balance } = useBalance({ address: userAddress })
  const { data: walletClient } = useWalletClient()
  const publicClient = usePublicClient()

  const [claimState, setClaimState] = useState<ClaimState>("loading")
  const [showFaucet, setShowFaucet] = useState(false)
  const [decryptedAmount, setDecryptedAmount] = useState<string | null>(null)
  const [decryptHandle, setDecryptHandle] = useState<Hex | null>(null)
  const [tokenSymbol, setTokenSymbol] = useState<string | null>(null)
  const [txHash, setTxHash] = useState<string | null>(null)
  const [decryptTxHash, setDecryptTxHash] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [campaignName, setCampaignName] = useState<string | null>(null)
  const [campaignDescription, setCampaignDescription] = useState<string | null>(null)

  // Fetch campaign metadata for branding
  useEffect(() => {
    if (!airdropAddress) return
    const fetchMeta = async () => {
      try {
        const res = await fetch(`/api/campaigns/${airdropAddress}`)
        if (res.ok) {
          const data = await res.json()
          if (data.metadata) {
            setCampaignName(data.metadata.name || null)
            setCampaignDescription(data.metadata.description || null)
          }
        }
      } catch {
        // Non-critical; fall back to generic UI
      }
    }
    fetchMeta()
  }, [airdropAddress])

  // Check eligibility using read-only isSignatureValid
  useEffect(() => {
    if (
      !isConnected ||
      !publicClient ||
      !airdropAddress ||
      !encryptedInput ||
      !signatureParam
    )
      return

    const check = async () => {
      try {
        setClaimState("loading")
        const { createConfidentialAirdropClient } = await import(
          "@tokenops/sdk/fhe-airdrop"
        )
        const client = createConfidentialAirdropClient({
          publicClient,
          address: airdropAddress,
        })

        // Read-only check: is this signature valid for this caller?
        const valid = await client.isSignatureValid({
          encryptedAmountHandle: encryptedInput.handle,
          signature: signatureParam,
          caller: userAddress!,
        })

        if (valid) {
          // Also fetch token symbol
          try {
            const tokenAddr = await client.token()
            const { erc20Abi } = await import("viem")
            const symbol = await publicClient.readContract({
              address: tokenAddr,
              abi: erc20Abi,
              functionName: "symbol",
            })
            setTokenSymbol(symbol as string)
          } catch {
            setTokenSymbol("TOKEN")
          }
          setClaimState("eligible")
        } else {
          setClaimState("not-eligible")
        }
      } catch (err) {
        // Distinguish: signature invalid vs network/contract error
        const msg =
          err instanceof Error ? err.message.toLowerCase() : ""
        if (msg.includes("invalid") || msg.includes("signature")) {
          setClaimState("not-eligible")
        } else {
          setErrorMsg(
            err instanceof Error ? err.message : "Eligibility check failed",
          )
          setClaimState("error")
        }
      }
    }
    check()
  }, [
    isConnected,
    publicClient,
    airdropAddress,
    encryptedInput,
    signatureParam,
    userAddress,
  ])

  const handleDecrypt = useCallback(async () => {
    if (!walletClient || !publicClient || !encryptedInput || !signatureParam)
      return
    setClaimState("decrypting")

    try {
      const { createConfidentialAirdropClient } = await import(
        "@tokenops/sdk/fhe-airdrop"
      )
      const client = createConfidentialAirdropClient({
        publicClient,
        walletClient,
        address: airdropAddress,
        aclAddress: "0xf0Ffdc93b7E186bC2f8CB3dAA75D86d1930A433D", // Sepolia ACL
      })

      const result = await client.getClaimAmount({
        encryptedInput,
        signature: signatureParam,
      })

      // getClaimAmount is an on-chain write (FHE.allow) that grants
      // decryption access to the recipient. The handle is now viewable
      // via the Zama relayer's userDecrypt.
      setDecryptHandle(result.handle)
      setDecryptedAmount(
        `Decryption granted. Handle: ${result.handle.slice(0, 18)}...`
      )
      setDecryptTxHash(result.hash)
      setClaimState("decrypted")
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Decryption failed")
      setClaimState("error")
    }
  }, [walletClient, publicClient, airdropAddress, encryptedInput, signatureParam])

  const handleClaim = useCallback(async () => {
    if (!walletClient || !publicClient || !encryptedInput || !signatureParam)
      return
    setClaimState("claiming")

    try {
      const { createConfidentialAirdropClient } = await import(
        "@tokenops/sdk/fhe-airdrop"
      )
      const client = createConfidentialAirdropClient({
        publicClient,
        walletClient,
        address: airdropAddress,
        aclAddress: "0xf0Ffdc93b7E186bC2f8CB3dAA75D86d1930A433D", // Sepolia ACL
      })

      const hash = await client.claim({
        encryptedInput,
        signature: signatureParam,
      })

      setTxHash(hash)
      setClaimState("claimed")
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Claim failed")
      setClaimState("error")
    }
  }, [walletClient, publicClient, airdropAddress, encryptedInput, signatureParam])

  if (!isConnected) {
    return (
      <div className="mx-auto max-w-lg px-4 pt-32 text-center">
        <h1 className="text-3xl font-bold text-white">
          {campaignName || "Claim Airdrop"}
        </h1>
        <p className="mt-4 text-gray-400">Connect your wallet.</p>
      </div>
    )
  }

  if (chainId !== sepolia.id) {
    return (
      <div className="mx-auto max-w-lg px-4 pt-32 text-center">
        <h1 className="text-3xl font-bold text-white">Wrong Network</h1>
        <p className="mt-4 text-gray-400">Switch to Sepolia.</p>
      </div>
    )
  }

  if (!encryptedInput || !signatureParam) {
    return (
      <div className="mx-auto max-w-lg px-4 pt-32 text-center">
        <h1 className="text-3xl font-bold text-white">
          {campaignName || "Claim Airdrop"}
        </h1>
        <p className="mt-4 text-gray-400">
          No claim data. Use the link from the airdrop creator.
        </p>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-lg px-4 pt-24 pb-20">
      <div>
        <h1 className="text-3xl font-bold text-white">
          {campaignName || "Claim Airdrop"}
        </h1>
        {campaignDescription && (
          <p className="mt-2 text-gray-400">{campaignDescription}</p>
        )}
      </div>

      {/* Sepolia ETH faucet: shown when balance is low */}
      {balance != null && balance.value < BigInt("10000000000000000") && (
        <div className="mt-6 rounded-xl border border-amber-500/20 bg-amber-500/5 p-4">
          <button
            onClick={() => setShowFaucet(!showFaucet)}
            className="flex w-full items-center justify-between text-left"
          >
            <span className="text-sm font-medium text-amber-300">
              You may need Sepolia ETH for gas. Get test ETH &rarr;
            </span>
            <span className="text-xs text-amber-400">
              {showFaucet ? "\u25B2" : "\u25BC"}
            </span>
          </button>
          {showFaucet && (
            <div className="mt-3 flex flex-col gap-2">
              <a
                href="https://www.alchemy.com/faucets/ethereum-sepolia"
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-lg bg-amber-600/20 px-3 py-2 text-sm text-amber-300 transition hover:bg-amber-600/30"
              >
                Alchemy Sepolia Faucet &nearr;
              </a>
              <a
                href="https://cloud.google.com/application/web3/faucet/ethereum/sepolia"
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-lg bg-amber-600/20 px-3 py-2 text-sm text-amber-300 transition hover:bg-amber-600/30"
              >
                Google Cloud Sepolia Faucet &nearr;
              </a>
            </div>
          )}
        </div>
      )}

      <div className="mt-8">
        {claimState === "loading" && (
          <div className="flex flex-col items-center gap-4 py-12">
            <div className="h-10 w-10 animate-spin rounded-full border-3 border-violet-500/20 border-t-violet-500" />
            <p className="text-gray-400">Checking eligibility...</p>
          </div>
        )}

        {claimState === "not-eligible" && (
          <div className="rounded-xl border border-gray-800 bg-gray-900/50 p-8 text-center">
            <p className="text-4xl">🔒</p>
            <h3 className="mt-4 text-lg font-semibold text-gray-300">
              Not Eligible
            </h3>
            <p className="mt-2 text-sm text-gray-500">
              This wallet cannot claim this airdrop.
            </p>
          </div>
        )}

        {claimState === "eligible" && (
          <div className="space-y-4">
            <div className="rounded-xl border border-violet-500/20 bg-violet-500/5 p-6">
              <h3 className="text-lg font-semibold text-white">
                {campaignName || "Confidential Airdrop"}
              </h3>
              <div className="mt-4 space-y-3">
                <div className="flex items-center justify-between rounded-lg bg-gray-900/50 px-4 py-3">
                  <span className="text-sm text-gray-400">Allocation</span>
                  <EncryptedAmount />
                </div>
                {tokenSymbol && (
                  <div className="flex items-center justify-between rounded-lg bg-gray-900/50 px-4 py-3">
                    <span className="text-sm text-gray-400">Token</span>
                    <span className="font-mono text-sm text-white">
                      {tokenSymbol}
                    </span>
                  </div>
                )}
              </div>
            </div>
            <button
              onClick={handleDecrypt}
              className="w-full rounded-lg bg-violet-600 px-4 py-3 font-medium text-white transition hover:bg-violet-500"
            >
              Decrypt Allocation
            </button>
          </div>
        )}

        {claimState === "decrypting" && (
          <div className="flex flex-col items-center gap-4 py-12">
            <div className="h-10 w-10 animate-spin rounded-full border-3 border-violet-500/20 border-t-violet-500" />
            <p className="text-gray-400">Authorizing decryption...</p>
            <p className="text-xs text-gray-500">
              Confirm the transaction in your wallet
            </p>
          </div>
        )}

        {claimState === "decrypted" && (
          <div className="space-y-4">
            <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-6 text-center">
              <h3 className="text-sm text-gray-400">Decryption Granted</h3>
              <p className="mt-2 text-sm text-emerald-400">
                Your allocation is now accessible. The FHE handle has been
                authorized for your address.
              </p>
              {decryptHandle && (
                <p className="mt-2 font-mono text-xs text-gray-500 break-all">
                  Handle: {decryptHandle}
                </p>
              )}
              {decryptTxHash && (
                <p className="mt-1 text-xs text-gray-500">
                  View on{" "}
                  <a
                    href={`https://sepolia.etherscan.io/tx/${decryptTxHash}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline"
                  >
                    Etherscan
                  </a>
                </p>
              )}
            </div>
            <button
              onClick={handleClaim}
              className="w-full rounded-lg bg-emerald-600 px-4 py-3 font-medium text-white transition hover:bg-emerald-500"
            >
              Claim Tokens
            </button>
          </div>
        )}

        {claimState === "claiming" && (
          <div className="flex flex-col items-center gap-4 py-12">
            <div className="h-10 w-10 animate-spin rounded-full border-3 border-emerald-500/20 border-t-emerald-500" />
            <p className="text-gray-400">Claiming...</p>
            <p className="text-xs text-gray-500">Confirm in your wallet</p>
          </div>
        )}

        {claimState === "claimed" && (
          <div className="space-y-4">
            <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-6 text-center">
              <p className="text-4xl">🎉</p>
              <h3 className="mt-4 text-xl font-semibold text-emerald-400">
                Claimed
              </h3>
              <p className="mt-2 text-sm text-gray-400">
                {tokenSymbol || "Tokens"} in your wallet
              </p>
              {txHash && (
                <p className="mt-3 font-mono text-xs text-gray-500 break-all">
                  TX: {txHash}
                </p>
              )}
            </div>
          </div>
        )}

        {claimState === "error" && (
          <div className="space-y-4">
            <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-6 text-center">
              <h3 className="text-lg font-semibold text-red-400">Error</h3>
              <p className="mt-2 text-sm text-gray-400">{errorMsg}</p>
            </div>
            <button
              onClick={() => setClaimState("eligible")}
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

// Wrap in Suspense — required by useSearchParams in Next.js App Router
export default function ClaimPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center pt-32">
          <div className="h-8 w-8 animate-spin rounded-full border-3 border-violet-500/20 border-t-violet-500" />
        </div>
      }
    >
      <ClaimContent />
    </Suspense>
  )
}
