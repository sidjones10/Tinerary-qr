"use client"

import Link from "next/link"
import { DiscoverFeed } from "@/components/discover/discover-feed"
import { useAuth } from "@/providers/auth-provider"

/**
 * /discover: the public discover page. Anyone can read it; the signed-in
 * home's "discover" tab shows the same feed.
 */
export default function DiscoverPage() {
  const { user, isLoading } = useAuth()

  return (
    <div className="brand-page flex min-h-dvh flex-col">
      <header className="bg-brand rounded-b-[28px] px-5 pb-4 pt-3 md:px-[5%] md:pb-[30px] md:pt-5">
        <div className="mx-auto flex max-w-[1120px] flex-col md:gap-2">
          <div className="flex min-h-[44px] items-center justify-between gap-4">
            <Link href="/" className="brand-wordmark inline-flex min-h-[44px] items-center text-xl no-underline md:text-2xl" aria-label="Tinerary home">
              Tinerary
            </Link>
            {!isLoading && (
              <Link
                href={user ? "/" : "/auth?redirectTo=%2Fdiscover"}
                className="inline-flex min-h-[44px] items-center text-[15px] font-semibold underline underline-offset-2"
              >
                {user ? "my feed" : "sign in"}
              </Link>
            )}
          </div>
          <h1 className="font-display text-[26px] font-bold leading-[30px] md:text-[2.75rem] md:leading-[1.15]">discover</h1>
          <p className="hidden text-[17px] leading-[26px] md:block">
            trips and nights out people actually planned. steal one and make it yours.
          </p>
        </div>
      </header>

      <main className="px-5 pt-4 md:px-[5%] md:pb-12 md:pt-7">
        <div className="mx-auto max-w-[1120px]">
          <DiscoverFeed viewerId={user?.id ?? null} />
        </div>
      </main>
    </div>
  )
}
