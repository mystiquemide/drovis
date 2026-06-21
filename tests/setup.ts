import { vi } from "vitest"

// ── Mock viem clients ──────────────────────────────────────────────────────

export const mockPublicClient = {
  readContract: vi.fn(),
  getBalance: vi.fn(),
  getBlockNumber: vi.fn(),
  waitForTransactionReceipt: vi.fn(),
} as const

export const mockWalletClient = {
  account: {
    address: "0x1111111111111111111111111111111111111111" as const,
  },
  signTypedData: vi.fn(),
  writeContract: vi.fn(),
  sendTransaction: vi.fn(),
} as const

// ── Mock wagmi hooks ────────────────────────────────────────────────────────

vi.mock("wagmi", () => ({
  useAccount: () => ({
    isConnected: true,
    chainId: 11155111, // Sepolia
    address: "0x1111111111111111111111111111111111111111" as const,
  }),
  useWalletClient: () => ({
    data: mockWalletClient,
  }),
  usePublicClient: () => mockPublicClient,
  useSwitchChain: () => ({
    switchChain: vi.fn(),
  }),
}))

// ── Mock wagmi/chains (Sepolia) ─────────────────────────────────────────────

vi.mock("wagmi/chains", () => ({
  sepolia: { id: 11155111, name: "Sepolia" },
}))

// ── Mock viem (minimal) ─────────────────────────────────────────────────────

vi.mock("viem", async () => {
  const actual = await vi.importActual("viem")
  return {
    ...actual,
    createPublicClient: vi.fn(() => mockPublicClient),
    createWalletClient: vi.fn(() => mockWalletClient),
    erc20Abi: [{ name: "symbol", type: "function" }],
  }
})

// ── Mock viem/chains ────────────────────────────────────────────────────────

vi.mock("viem/chains", () => ({
  sepolia: { id: 11155111, name: "Sepolia" },
}))

// ── Mock @zama-fhe/sdk ──────────────────────────────────────────────────────

vi.mock("@zama-fhe/sdk", () => ({
  RelayerWeb: vi.fn().mockImplementation(() => ({
    terminate: vi.fn(),
  })),
  SepoliaConfig: {
    chainId: 11155111,
    gatewayUrl: "https://gateway.sepolia.zama.ai",
    relayerUrl: "https://relayer.sepolia.zama.ai",
  },
}))

// ── Mock @tokenops/sdk/fhe-airdrop ─────────────────────────────────────────

vi.mock("@tokenops/sdk/fhe-airdrop", () => ({
  createConfidentialAirdropFactoryClient: vi.fn(() => ({
    createConfidentialAirdrop: vi.fn().mockResolvedValue({
      airdrop: "0x2222222222222222222222222222222222222222" as const,
      hash: "0xabc123" as const,
    }),
    fundConfidentialAirdrop: vi.fn().mockResolvedValue("0xdef456"),
    defaultGasFee: vi.fn().mockResolvedValue(BigInt(100000)),
  })),
  createConfidentialAirdropClient: vi.fn(() => ({
    isSignatureValid: vi.fn().mockResolvedValue(true),
    token: vi.fn().mockResolvedValue("0x3333333333333333333333333333333333333333"),
    getClaimAmount: vi.fn().mockResolvedValue({
      handle: "0x11112222333344445555",
      hash: "0xgetclaimhash",
    }),
    claim: vi.fn().mockResolvedValue("0xclaimtxhash"),
  })),
  encryptUint64: vi.fn().mockResolvedValue({
    handle: "0xffaabbccddee",
    inputProof: "0x00ff",
  }),
  signClaimAuthorization: vi.fn().mockResolvedValue("0xsignaturevalue"),
}))

// ── Helpers ─────────────────────────────────────────────────────────────────

/** Reset all mocks between tests */
export function resetMocks() {
  vi.clearAllMocks()
}
