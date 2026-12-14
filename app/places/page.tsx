import type { Metadata } from "next"
import Link from "next/link"
import { AppHeader } from "@/components/app-header"
import { SiteFooter } from "@/components/site/site-footer"
import { placePages, placePath } from "@/lib/seo"
import { fetchIndexCandidates } from "@/lib/seo-data"

export const revalidate = 3600

const TITLE = "places people planned trips and nights out"
const DESCRIPTION = "every place with trips and nights out on tinerary. pick one and steal a plan."

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/places" },
  openGraph: { title: TITLE, description: DESCRIPTION, url: "/places", siteName: "Tinerary", type: "website" },
}

const plural = (n: number) => `${n} ${n === 1 ? "plan" : "plans"}`

/** /places: every place page (story 105). The footer links here. */
export default async function PlacesPage() {
  const pages = placePages(await fetchIndexCandidates().catch(() => []))

  return (
    <div className="brand-page flex min-h-dvh flex-col">
      <AppHeader />
      <div className="bg-brand rounded-b-[28px] px-5 pb-5 pt-4 md:px-[5%] md:pb-[30px] md:pt-6">
        <div className="mx-auto flex max-w-[1120px] flex-col gap-2">
          <h1 className="font-display text-[30px] font-bold leading-[34px] md:text-[2.75rem] md:leading-[1.15]">places</h1>
          <p className="text-[17px] leading-[26px]">where people planned trips and nights out. pick one.</p>
        </div>
      </div>
      <main className="flex-1 px-5 pb-16 pt-6 md:px-[5%] md:pt-8">
        <div className="mx-auto max-w-[1120px]">
          {pages.length === 0 ? (
            <p className="text-lg">
              no place has two plans yet.{" "}
              <Link href="/discover" className="font-semibold underline underline-offset-4">
                see everything on discover
              </Link>
            </p>
          ) : (
            <ul className="m-0 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3">
              {pages.map((page) => (
                <li key={page.slug}>
                  <Link
                    href={placePath(page.slug)}
                    className="flex min-h-[64px] w-full items-center justify-between gap-3 rounded-[18px] border-2 border-brand-ink bg-white px-4 py-3 text-brand-ink no-underline shadow-[3px_3px_0_var(--brand-ink)] hover:bg-brand-tint"
                  >
                    <span className="break-words font-display text-lg font-bold">{page.name}</span>
                    <span className="shrink-0 text-sm font-semibold">{plural(page.plans.length)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </main>
      <SiteFooter />
    </div>
  )
}
