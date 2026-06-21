import { getDefaultConfig } from "@rainbow-me/rainbowkit"
import { sepolia } from "wagmi/chains"

const projectId = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID
if (!projectId) {
  throw new Error(
    "NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID is required. Set it in .env.local",
  )
}

export const config = getDefaultConfig({
  appName: "Drovis",
  projectId,
  chains: [sepolia],
  ssr: true,
})
