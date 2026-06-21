import { Button } from "@/components/ui/button"
import Link from "next/link"

export function Hero() {
  return (
    <section className="relative pt-32 pb-20 px-4">
      <div className="mx-auto max-w-4xl text-center">
        <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-violet-500/20 bg-violet-500/10 px-4 py-1.5">
          <span className="h-2 w-2 rounded-full bg-violet-400 animate-pulse" />
          <span className="text-xs font-medium text-violet-300">
            Built on Zama fhEVM + TokenOps SDK
          </span>
        </div>
        <h1 className="text-5xl font-bold tracking-tight text-white sm:text-6xl">
          Distribute tokens
          <br />
          <span className="text-violet-400">without leaking onchain</span>
        </h1>
        <p className="mt-6 text-lg text-gray-400 max-w-2xl mx-auto">
          Drovis encrypts every recipient allocation using Fully Homomorphic
          Encryption. Recipient addresses, amounts, and vesting schedules stay
          hidden — only the intended recipient can decrypt their share.
        </p>
        <div className="mt-8 flex items-center justify-center gap-4">
          <Link href="/create">
            <Button size="lg">Create Airdrop</Button>
          </Link>
          <Link href="/dashboard">
            <Button variant="outline" size="lg">
              View Dashboard
            </Button>
          </Link>
        </div>
      </div>
    </section>
  )
}
