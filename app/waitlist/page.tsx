import type { Metadata } from "next"
import { AppHeader } from "@/components/app-header"
import { SiteFooter } from "@/components/site/site-footer"
import { BetaWaitlistForm } from "@/components/beta-waitlist-form"

const DESCRIPTION =
  "your trip deserves to leave the group chat. get on the list for the tinerary beta: plan trips with your people, or steal one someone already planned."

export const metadata: Metadata = {
  // The layout adds " · Tinerary".
  title: "join the beta",
  description: DESCRIPTION,
  openGraph: { title: "join the tinerary beta", description: DESCRIPTION, url: "/waitlist", siteName: "Tinerary", type: "website" },
  twitter: { card: "summary_large_image", title: "join the tinerary beta", description: DESCRIPTION },
}

interface PageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}

/**
 * The beta waitlist. Strangers are let in in waves, so nothing here promises
 * instant access. ?src= says where the visitor came from (a reel, a bio link)
 * and is saved with the row, e.g. /waitlist?src=ig-reel-nola.
 */
export default async function WaitlistPage({ searchParams }: PageProps) {
  const raw = (await searchParams)?.src
  const src =
    typeof raw === "string"
      ? raw
          .toLowerCase()
          .replace(/[^a-z0-9-_]/g, "")
          .slice(0, 60)
      : ""
  const source = src ? `waitlist:${src}` : "waitlist"

  return (
    <div className="brand-page flex min-h-screen flex-col">
      <AppHeader />

      <main className="bg-brand flex flex-1 items-center justify-center px-6 py-16 sm:px-10">
        <div className="w-full max-w-2xl text-center">
          <p className="brand-eyebrow mb-6">the beta</p>

          <h1 className="brand-heading mb-6 text-4xl sm:text-5xl">
            your trip deserves to leave the group chat.
          </h1>

          <p className="mx-auto mb-10 max-w-xl text-lg leading-relaxed lowercase">
            tinerary is where the plan lives: who&apos;s in, where you&apos;re staying, what
            you&apos;re doing each day. we&apos;re opening the beta in small waves, san antonio
            first. get on the list and we&apos;ll email you when it&apos;s your turn.
          </p>

          <BetaWaitlistForm source={source} />
        </div>
      </main>

      <SiteFooter />
    </div>
  )
}
