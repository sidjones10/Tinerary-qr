"use client"

import Link from "next/link"
import { FoundersListSignup } from "@/components/founders-list-signup"
import { SiteFooter } from "@/components/site/site-footer"

export default function ComingSoonPage() {
  return (
    <div className="min-h-screen flex flex-col bg-brand">
      <header className="px-6 sm:px-10 py-6 flex items-center justify-between text-sm font-semibold">
        <Link href="/" className="text-lg font-bold hover:underline">
          Tinerary
        </Link>
        <nav className="flex items-center gap-5">
          <Link href="/" className="hover:underline">Home</Link>
          <Link href="/auth" className="hover:underline">Sign in</Link>
        </nav>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 sm:px-10 py-16">
        <div className="w-full max-w-2xl text-center">
          <p className="brand-eyebrow mb-6">Early access</p>

          <h1 className="brand-heading text-4xl sm:text-5xl mb-8">
            This part isn&apos;t open yet.
          </h1>

          <p className="text-lg leading-relaxed max-w-xl mx-auto mb-10">
            Tinerary is in a private launch. The rest of the app is rolling out to a
            small group of authors first. Leave your email and we&apos;ll bring you in.
          </p>

          <FoundersListSignup source="coming-soon" tone="brand" placeholder="you@example.com" />

          <p className="mt-8">
            <Link href="/" className="inline-flex min-h-[44px] items-center font-semibold underline underline-offset-4">
              Back to home
            </Link>
          </p>
        </div>
      </main>

      <SiteFooter />
    </div>
  )
}
