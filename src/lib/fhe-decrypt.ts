/**
 * FHE Decryption Utility for Drovis
 *
 * Uses fhevmjs to reencrypt ciphertext handles from the VerifiableSum
 * contract via the Zama Gateway on Sepolia. Only works in browser contexts
 * where the Gateway is reachable (gateway.sepolia.zama.ai).
 *
 * Flow: contract → get ciphertext handle → fhevmjs.reencrypt() → decrypted value
 */

import type { WalletClient } from "viem";
import { sepolia } from "viem/chains";

// Sepolia coprocessor addresses (from ZamaConfig.sol)
const KMS_CONTRACT = "0xbE0E383937d564D7FF0BC3b46c51f0bF8d5C311A";
const ACL_CONTRACT = "0xf0Ffdc93b7E186bC2f8CB3dAA75D86d1930A433D";
const GATEWAY_URL = "https://gateway.sepolia.zama.ai";

interface FhevmInstance {
  generateKeypair(): { publicKey: string; privateKey: string };
  createEIP712(
    publicKey: string,
    contractAddress: string
  ): {
    domain: Record<string, unknown>;
    types: Record<string, unknown>;
    message: Record<string, unknown>;
  };
  reencrypt(
    handle: bigint,
    privateKey: string,
    publicKey: string,
    signature: string,
    contractAddress: string,
    userAddress: string
  ): Promise<bigint>;
}

let _instance: FhevmInstance | null = null;

async function getInstance(
  walletProvider: unknown
): Promise<FhevmInstance> {
  if (_instance) return _instance;

  // Dynamic import — fhevmjs only works in browser (WASM)
  const { createInstance } = await import("fhevmjs/web");

  _instance = (await createInstance({
    kmsContractAddress: KMS_CONTRACT,
    aclContractAddress: ACL_CONTRACT,
    chainId: sepolia.id,
    gatewayUrl: GATEWAY_URL,
    network: walletProvider as never,
  })) as FhevmInstance;

  return _instance;
}

export interface DecryptResult {
  /** The decrypted value as a bigint (0 = sum matches funded total). */
  value: bigint;
  /** The ciphertext handle that was decrypted. */
  handle: string;
}

/**
 * Decrypt an euint64 ciphertext handle from the VerifiableSum contract.
 *
 * @param handle         The bytes32 ciphertext handle (from getDiscrepancy / getSum).
 * @param contractAddress The VerifiableSum contract address.
 * @param walletClient    The user's viem WalletClient (for EIP-712 signing).
 * @param walletProvider  The EIP-1193 provider (window.ethereum).
 */
export async function decryptDiscrepancy(
  handle: `0x${string}`,
  contractAddress: `0x${string}`,
  walletClient: WalletClient,
  walletProvider: unknown
): Promise<DecryptResult> {
  const instance = await getInstance(walletProvider);

  // Generate a fresh keypair for this decryption
  const { publicKey, privateKey } = instance.generateKeypair();

  // Create EIP-712 signature so the Gateway can verify the user
  const eip712 = instance.createEIP712(publicKey, contractAddress);

  // Sign with the user's wallet
  const accounts = await walletClient.getAddresses();
  const userAddress = accounts[0];
  const primaryType = Object.keys(eip712.types)[0];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const signature = await (walletClient as any).signTypedData({
    account: userAddress,
    domain: eip712.domain,
    types: eip712.types,
    primaryType,
    message: eip712.message,
  }) as string;

  // Convert hex handle to bigint for fhevmjs
  const handleBigInt = BigInt(handle);

  // Call the Gateway via fhevmjs reencrypt
  const decrypted = await instance.reencrypt(
    handleBigInt,
    privateKey,
    publicKey,
    signature,
    contractAddress,
    userAddress
  );

  return { value: decrypted, handle };
}

/**
 * Format a decrypted discrepancy for display.
 * 0 = "sum matches" (the encrypted total equals the funded amount).
 */
export function formatDiscrepancy(value: bigint): {
  label: string;
  isMatch: boolean;
} {
  if (value === BigInt(0)) {
    return { label: "✅ Sum matches funded total", isMatch: true };
  }
  return {
    label: `⚠️ Mismatch: difference is ${value.toString()}`,
    isMatch: false,
  };
}
