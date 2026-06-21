import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Lock, FileCheck, Layers, EyeOff } from "lucide-react"

const items = [
  {
    icon: Lock,
    title: "FHE Encryption",
    description:
      "Every allocation is encrypted onchain via Zama fhEVM. Amounts are ciphertext — invisible to block explorers and frontrunners.",
  },
  {
    icon: FileCheck,
    title: "EIP-712 Signed Claims",
    description:
      "Recipients authenticate with an admin-signed EIP-712 authorization. No one can claim someone else's allocation.",
  },
  {
    icon: Layers,
    title: "TokenOps SDK",
    description:
      "Built on the OpenZeppelin-audited TokenOps ConfidentialAirdrop factory. Pre-deployed on Sepolia — no custom contracts needed.",
  },
  {
    icon: EyeOff,
    title: "Complete Privacy",
    description:
      "Recipient addresses, allocation sizes, and claim status are all confidential. Only the admin and the recipient know the details.",
  },
]

export function Features() {
  return (
    <section className="py-20 px-4">
      <div className="mx-auto max-w-6xl">
        <h2 className="text-3xl font-bold text-white text-center">
          How It Works
        </h2>
        <p className="mt-4 text-gray-400 text-center max-w-xl mx-auto">
          A confidential airdrop platform that keeps your token distribution
          private from creation to claim.
        </p>
        <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {items.map((item) => (
            <Card key={item.title}>
              <CardHeader>
                <item.icon className="h-8 w-8 text-violet-400 mb-3" />
                <CardTitle>{item.title}</CardTitle>
                <CardDescription>{item.description}</CardDescription>
              </CardHeader>
            </Card>
          ))}
        </div>
      </div>
    </section>
  )
}
