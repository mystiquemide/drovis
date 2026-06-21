import type { PublicClient, Address, Hex } from "viem"
import {
  confidentialAirdropFactoryAbi,
} from "@tokenops/sdk/fhe-airdrop"

// Factory address on Sepolia (from @tokenops/sdk deployed addresses)
const FACTORY_ADDRESS: Address =
  "0xbE6A3B78B36684fFee48De77d47Bc3393F5Acd4c"

// Known gas estimates for fhEVM operations (fallback values, in gas units)
const FALLBACK_DEPLOY_GAS = BigInt(600_000)
const FALLBACK_FUND_GAS = BigInt(400_000)

// Average gas price on Sepolia in wei (30 gwei)
const DEFAULT_GAS_PRICE = BigInt(30_000_000_000)

export interface AirdropParams {
  token: Address
  startTimestamp: number
  endTimestamp: number
  canExtendClaimWindow: boolean
  admin: Address
}

function toAbiParams(params: AirdropParams) {
  return {
    token: params.token,
    startTime: params.startTimestamp,
    endTime: params.endTimestamp,
    canExtendClaimWindow: params.canExtendClaimWindow,
    admin: params.admin,
  }
}

/**
 * Estimate gas for deploying an airdrop clone via the factory's
 * createConfidentialAirdrop method. Uses eth_estimateGas under the hood.
 *
 * Returns fallback estimate if the RPC call fails (e.g. network issues).
 */
export async function estimateDeployGas(
  publicClient: PublicClient,
  params: AirdropParams,
  userSalt: Hex,
): Promise<bigint> {
  try {
    const gas = await publicClient.estimateContractGas({
      address: FACTORY_ADDRESS,
      abi: confidentialAirdropFactoryAbi,
      functionName: "createConfidentialAirdrop",
      args: [toAbiParams(params), userSalt],
    })
    return gas
  } catch {
    return FALLBACK_DEPLOY_GAS
  }
}

/**
 * Estimate gas for a single fundConfidentialAirdrop call.
 * Uses eth_estimateGas against the factory contract.
 *
 * Since funding requires valid encrypted handles, eth_estimateGas will
 * likely revert when passed dummy encrypted data on fhEVM. In that case
 * we fall back to a known average gas estimate.
 */
export async function estimateFundGas(
  publicClient: PublicClient,
  params: AirdropParams,
  userSalt: Hex,
  deployer: Address,
  gasFee: bigint,
): Promise<bigint> {
  // Dummy encrypted input -- fhEVM nodes typically reject these in eth_estimateGas
  // because the ACL check fails. We attempt the call anyway; if it succeeds on
  // some node configurations we get a real estimate, otherwise we fall back.
  try {
    const dummyHandle = ("0x" + "00".repeat(32)) as Hex
    const dummyProof = ("0x" + "00".repeat(32)) as Hex

    const gas = await publicClient.estimateContractGas({
      address: FACTORY_ADDRESS,
      abi: confidentialAirdropFactoryAbi,
      functionName: "fundConfidentialAirdrop",
      args: [
        params.token,
        toAbiParams(params),
        userSalt,
        deployer,
        gasFee,
        dummyHandle,
        dummyProof,
      ],
    })
    return gas
  } catch {
    return FALLBACK_FUND_GAS
  }
}

export interface GasEstimate {
  deployGas: bigint
  fundGas: bigint
  totalGas: bigint
  totalEth: number
  estimatedTimeSeconds: number
  transactions: {
    deploy: number
    fund: number
    sign: number
  }
}

/**
 * Compute total estimated ETH cost and time for a campaign.
 *
 * - deploy: 1 transaction (createConfidentialAirdrop)
 * - fund: N transactions (one per recipient)
 * - sign: N off-chain EIP-712 signatures (zero gas)
 *
 * Time estimate: ~30 seconds per tx (wallet popup + block inclusion)
 * plus 30 seconds for the deploy tx.
 */
export function estimateTotalCost(
  deployGas: bigint,
  fundGas: bigint,
  recipientCount: number,
  gasPriceWei: bigint = DEFAULT_GAS_PRICE,
): GasEstimate {
  const fundTransactions = recipientCount
  const signTransactions = recipientCount // off-chain, zero gas

  const totalGas = deployGas + fundGas * BigInt(fundTransactions)

  // Total ETH cost
  const totalWei = totalGas * gasPriceWei
  const totalEth = Number(totalWei) / 1e18

  // Time estimate: ~30s per fund tx (wallet confirm + block inclusion),
  // plus 30s for the deploy tx.
  const estimatedTimeSeconds = recipientCount * 30 + 30

  return {
    deployGas,
    fundGas,
    totalGas,
    totalEth,
    estimatedTimeSeconds,
    transactions: {
      deploy: 1,
      fund: fundTransactions,
      sign: signTransactions,
    },
  }
}

/**
 * One-shot convenience: estimates deploy + fund gas and returns the full
 * cost breakdown. Used from the review step before deployment.
 */
export async function previewGasEstimate(
  publicClient: PublicClient,
  params: AirdropParams,
  userSalt: Hex,
  deployer: Address,
  gasFee: bigint,
  recipientCount: number,
): Promise<GasEstimate> {
  const [deployGas, fundGas] = await Promise.all([
    estimateDeployGas(publicClient, params, userSalt),
    estimateFundGas(publicClient, params, userSalt, deployer, gasFee),
  ])

  return estimateTotalCost(deployGas, fundGas, recipientCount)
}

/** Format a bigint gas value as a human-readable string with commas */
export function formatGas(gas: bigint): string {
  return gas.toLocaleString()
}

/** Format ETH value to 3-4 decimal places */
export function formatEth(eth: number): string {
  return eth.toFixed(eth < 0.001 ? 6 : 4)
}

/** Format seconds into a human-readable duration */
export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds} seconds`
  const mins = Math.floor(seconds / 60)
  const secs = seconds % 60
  if (mins < 60) return secs > 0 ? `${mins} min ${secs}s` : `${mins} min`
  const hrs = Math.floor(mins / 60)
  const remainingMins = mins % 60
  return remainingMins > 0
    ? `${hrs}h ${remainingMins}m`
    : `${hrs}h`
}
