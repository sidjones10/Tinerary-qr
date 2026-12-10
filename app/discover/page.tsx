"use client"

import { AppHeader } from "@/components/app-header"
import { DiscoverFeed } from "@/components/discover/discover-feed"
import { useAuth } from "@/providers/auth-provider"

/**
 * /discover: the public discover page. Anyone can read it; the signed-in
 * home's "discover" tab shows the same feed.
 */
export default function DiscoverPage() {
  const { user } = useAuth()

  return (
    <div className="brand-page flex min-h-dvh flex-col">
      <AppHeader />
      <div className="bg-brand rounded-b-[28px] px-5 pb-4 pt-3 md:px-[5%] md:pb-[30px] md:pt-5">
        <div className="mx-auto flex max-w-[1120px] flex-col md:gap-2">
          <h1 className="font-display text-[26px] font-bold leading-[30px] md:text-[2.75rem] md:leading-[1.15]">discover</h1>
          <p className="hidden text-[17px] leading-[26px] md:block">
            trips and nights out people actually planned. steal one and make it yours.
          </p>
        </div>
      </div>

      <main className="px-5 pt-4 md:px-[5%] md:pb-12 md:pt-7">
        <div className="mx-auto max-w-[1120px]">
          <DiscoverFeed viewerId={user?.id ?? null} />
        </div>
      </main>
    </div>
  )
}
