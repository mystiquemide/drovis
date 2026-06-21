import type { Metadata } from "next"
import { Suspense } from "react"
import { Geist, Geist_Mono } from "next/font/google"
import "./globals.css"
import { Nav } from "@/components/layout/nav"
import { Footer } from "@/components/layout/footer"
import { ToastProvider } from "@/components/ui/toast"
import { Web3Provider } from "@/components/web3/web3-provider"

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] })
const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
})

export const metadata: Metadata = {
  title: "Drovis — Confidential Token Distribution",
  description:
    "Distribute tokens privately. Built on Zama fhEVM and TokenOps SDK.",
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased dark`}
    >
      <body className="min-h-full bg-gray-950 text-gray-100 flex flex-col">
        <Web3Provider>
          <ToastProvider>
            <Nav />
            <main className="flex-1">
              <Suspense
                fallback={
                  <div className="flex items-center justify-center pt-32">
                    <div className="h-8 w-8 animate-spin rounded-full border-3 border-violet-500/20 border-t-violet-500" />
                  </div>
                }
              >
                {children}
              </Suspense>
            </main>
            <Footer />
          </ToastProvider>
        </Web3Provider>
      </body>
    </html>
  )
}
