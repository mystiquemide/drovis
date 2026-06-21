import { Button } from "@/components/ui/button"
import Link from "next/link"

export function CTA() {
  return (
    <section className="py-20 px-4">
      <div className="mx-auto max-w-3xl text-center rounded-2xl border border-violet-500/20 bg-violet-500/5 p-12">
        <h2 className="text-3xl font-bold text-white">
          Start Your First Confidential Airdrop
        </h2>
        <p className="mt-4 text-gray-400">
          Upload a CSV of recipients. Deploy on Sepolia. Share claim links. Your
          distribution stays private end-to-end.
        </p>
        <div className="mt-6">
          <Link href="/create">
            <Button size="lg">Create Airdrop</Button>
          </Link>
        </div>
        <p className="mt-4 text-xs text-gray-500">
          Powered by Zama fhEVM and the TokenOps ConfidentialAirdrop factory
        </p>
      </div>
    </section>
  )
}
