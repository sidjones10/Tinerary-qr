import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { AppHeader } from "@/components/app-header"
import { SiteFooter } from "@/components/site/site-footer"
import { PlacePlanList } from "@/components/places/place-plan-list"
import { MIN_PLACE_PLANS, nearbyPlaces, placeHeading, placePages, placePath } from "@/lib/seo"
import { fetchIndexCandidates } from "@/lib/seo-data"

export const revalidate = 3600

interface PageProps {
  params: Promise<{ slug: string }>
}

async function load(slug: string) {
  const all = placePages(await fetchIndexCandidates().catch(() => []), 1)
  const page = all.find((p) => p.slug === slug.toLowerCase())
  // Links go only to pages search engines may list.
  return { page, pages: all.filter((p) => p.plans.length >= MIN_PLACE_PLANS) }
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params
  const { page } = await load(slug)
  if (!page) return { title: "not found", robots: { index: false, follow: false } }
  const heading = placeHeading(page.name)
  const description = `${page.plans.length} trips and nights out in ${page.name} that people actually planned. steal one and make it yours.`
  return {
    title: heading,
    description,
    alternates: { canonical: placePath(page.slug) },
    // One plan opens the page (discover links to it) but isn't a page worth finding yet.
    ...(page.plans.length < MIN_PLACE_PLANS ? { robots: { index: false, follow: true } } : {}),
    openGraph: { title: heading, description, url: placePath(page.slug), siteName: "Tinerary", type: "website" },
  }
}

/**
 * /places/<town>: every plan that can be found in one place (story 105).
 * The canonical address for a place; discover's place mode links here.
 */
export default async function PlacePage({ params }: PageProps) {
  const { slug } = await params
  const { page, pages } = await load(slug)
  if (!page) notFound()
  const nearby = nearbyPlaces(page, pages)

  return (
    <div className="brand-page flex min-h-dvh flex-col">
      <AppHeader />
      <div className="bg-brand rounded-b-[28px] px-5 pb-5 pt-4 md:px-[5%] md:pb-[30px] md:pt-6">
        <div className="mx-auto flex max-w-[1120px] flex-col gap-2">
          <h1 className="font-display text-[30px] font-bold leading-[34px] md:text-[2.75rem] md:leading-[1.15]">{placeHeading(page.name)}</h1>
          <p className="text-[17px] leading-[26px]">
            {page.plans.length === 1 ? "1 plan" : `${page.plans.length} plans`} people actually made in {page.name}. steal one and make it yours.
          </p>
        </div>
      </div>

      <main className="flex-1 px-5 pb-16 pt-6 md:px-[5%] md:pt-8">
        <div className="mx-auto flex max-w-[1120px] flex-col gap-10">
          <PlacePlanList plans={page.plans} />

          <p className="m-0">
            <Link
              href={`/discover?place=${page.slug}`}
              className="inline-flex min-h-[44px] items-center font-semibold underline underline-offset-4"
            >
              scroll {page.name} on discover
            </Link>
          </p>

          {nearby.length > 0 && (
            <section aria-labelledby="more-places" className="flex flex-col gap-3">
              <h2 id="more-places" className="font-display text-[22px] font-bold leading-7 md:text-[26px] md:leading-8">
                more places
              </h2>
              <ul className="m-0 flex list-none flex-wrap gap-2.5 p-0">
                {nearby.map((p) => (
                  <li key={p.slug}>
                    <Link
                      href={placePath(p.slug)}
                      className="inline-flex min-h-[44px] items-center rounded-full border-2 border-brand-ink bg-white px-4 font-semibold no-underline hover:bg-brand-tint"
                    >
                      {p.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </main>
      <SiteFooter />
    </div>
  )
}
