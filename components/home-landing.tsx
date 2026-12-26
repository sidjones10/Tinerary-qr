"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Moon, Plane } from "lucide-react"
import { AppHeader } from "@/components/app-header"
import { SiteFooter } from "@/components/site/site-footer"
import { FoundersListSignup } from "@/components/founders-list-signup"
import { WhyTinerary } from "@/components/why-tinerary"
import {
  DESKTOP_QUERY,
  DISCOVER_PATH,
  EXAMPLE_LINK,
  FEATURED_SIZES,
  HERO_PANEL_ALPHA,
  HERO_PHOTO,
  HERO_TINT_ALPHA,
  HOME_COPY,
  START_PATH,
  featuredCards,
  type FeaturedCard,
} from "@/lib/homepage"
import { fetchHomepageFeatured } from "@/lib/homepage-data"
import { featuredHref } from "@/lib/first-screen"
import { createClient } from "@/lib/supabase/client"

/** A 1×1 gif: the <source> that keeps a layout's photo from loading where that layout is hidden. */
const NOTHING = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"
const PHONE_QUERY = `not all and ${DESKTOP_QUERY}`

/**
 * Story 98: the homepage for people who aren't signed in. It sells what the
 * product does now: plan it, add your people, or steal a trip. Featured
 * trips are real public plans Sid picks in admin; with none, the section
 * isn't shown at all.
 */
export function HomeLanding({ initialFeatured = null }: { initialFeatured?: FeaturedCard[] | null }) {
  const [featured, setFeatured] = useState<FeaturedCard[] | null>(initialFeatured)

  useEffect(() => {
    if (initialFeatured !== null) return
    let cancelled = false
    fetchHomepageFeatured(createClient()).then((rows) => !cancelled && setFeatured(featuredCards(rows)))
    return () => {
      cancelled = true
    }
  }, [initialFeatured])

  const first = featured?.[0] ?? null

  return (
    <div className="brand-page flex min-h-screen flex-col">
      <AppHeader />

      <main className="flex-1">
        <Hero />
        {featured && featured.length > 0 && <FeaturedTrips cards={featured} />}
        <WhyTinerary />
        <HowItWorks picture={first} />
        <Bottom />
      </main>

      <SiteFooter />
    </div>
  )
}

function Hero() {
  return (
    <section aria-labelledby="home-headline" className="relative overflow-hidden bg-brand">
      {/* Phones: Sid's photo under the gradient, as a tinted image. */}
      <picture className="lg:hidden">
        <source media={DESKTOP_QUERY} srcSet={NOTHING} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={HERO_PHOTO.phone.src}
          srcSet={HERO_PHOTO.phone.srcSet}
          sizes={HERO_PHOTO.phone.sizes}
          width={HERO_PHOTO.phone.width}
          height={HERO_PHOTO.phone.height}
          alt={HERO_PHOTO.alt}
          fetchPriority="high"
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover object-top lg:hidden"
        />
      </picture>
      <div aria-hidden="true" className="absolute inset-0 bg-brand lg:hidden" style={{ opacity: HERO_TINT_ALPHA }} />

      <div className="relative mx-auto grid max-w-6xl grid-cols-1 items-center lg:grid-cols-[1.1fr_1fr] lg:gap-14 lg:px-6 lg:py-20">
        {/* On phones the words sit low, over the steps: the calm part of the photo. */}
        <div className="pt-36 sm:pt-56 lg:pt-0">
          <div className="relative px-6 pb-7 pt-5 sm:px-10 lg:p-0">
            {/* The gradient behind the words, opaque enough for WCAG AA over any photo. */}
            <div
              aria-hidden="true"
              className="absolute inset-x-0 -top-10 bottom-0 bg-brand lg:hidden"
              style={{
                opacity: HERO_PANEL_ALPHA,
                maskImage: "linear-gradient(to bottom, transparent 0, #000 2.5rem)",
                WebkitMaskImage: "linear-gradient(to bottom, transparent 0, #000 2.5rem)",
              }}
            />
            <div className="relative">
              <h1 id="home-headline" className="brand-heading text-[2.125rem] leading-[1.08] sm:text-5xl lg:text-6xl">
                {HOME_COPY.headline}
              </h1>
              <p className="mt-3 max-w-xl text-lg lowercase sm:mt-5 sm:text-xl">{HOME_COPY.sub}</p>
              <div className="mt-5 flex flex-wrap gap-3 sm:mt-8">
                <Link href={START_PATH} className="btn-on-brand px-5 sm:px-7">
                  {HOME_COPY.start}
                </Link>{" "}
                {/* The space keeps the two buttons apart in the page's text, where search engines read it. */}
                <Link href={DISCOVER_PATH} className="btn-on-brand-outline px-5 sm:px-7">
                  {HOME_COPY.steal}
                </Link>
              </div>
            </div>
          </div>
        </div>

        {/* Desktop: the same photo as a card beside the headline. */}
        <div className="hidden lg:block">
          <div className="brand-card brand-tilt-r mx-auto max-w-[420px] overflow-hidden">
            <picture>
              <source media={PHONE_QUERY} srcSet={NOTHING} />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={HERO_PHOTO.desktop.src}
                srcSet={HERO_PHOTO.desktop.srcSet}
                sizes={HERO_PHOTO.desktop.sizes}
                width={HERO_PHOTO.desktop.width}
                height={HERO_PHOTO.desktop.height}
                alt={HERO_PHOTO.alt}
                fetchPriority="high"
                decoding="async"
                className="block h-auto w-full"
              />
            </picture>
          </div>
        </div>
      </div>
    </section>
  )
}

function FeaturedTrips({ cards }: { cards: FeaturedCard[] }) {
  return (
    <section aria-labelledby="featured-heading" className="mx-auto max-w-6xl px-6 pb-14 pt-5 sm:pt-12">
      <h2 id="featured-heading" className="brand-heading text-2xl sm:text-4xl">
        {HOME_COPY.featured}
      </h2>
      <ul className="mt-4 grid grid-cols-1 gap-6 sm:mt-8 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((card, i) => (
          <li key={card.id} className={i % 2 ? "brand-tilt-r" : "brand-tilt-l"}>
            <FeaturedTripCard card={card} />
          </li>
        ))}
      </ul>
    </section>
  )
}

/** One featured plan. The whole card opens it on discover; "steal this trip" sits above that link. */
function FeaturedTripCard({ card }: { card: FeaturedCard }) {
  const router = useRouter()
  // Story 119: a tap opens full-screen discover at this card. The link itself
  // still names the plan's page, for search engines and "open in a new tab".
  const open = (event: React.MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    router.push(featuredHref(card.id))
  }
  return (
    <article className="brand-card brand-card-link relative flex h-full flex-col overflow-hidden">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={card.image.src}
        srcSet={card.image.srcSet ?? undefined}
        sizes={card.image.srcSet ? FEATURED_SIZES : undefined}
        width={card.image.width}
        height={card.image.height}
        alt={card.image.alt}
        loading="lazy"
        decoding="async"
        className="aspect-[4/3] w-full border-b-2 border-brand-ink object-cover"
      />
      <div className="flex flex-1 flex-col p-4">
        <h3 className="brand-heading text-xl normal-case">
          <Link href={card.href} onClick={open} className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none">
            {card.title}
          </Link>
        </h3>
        <p className="mt-1 text-brand-ink">{card.place}</p>
        <p className="text-sm text-brand-muted">{card.length}</p>
        {card.madeBy && <p className="mt-1 text-sm text-brand-muted">{card.madeBy}</p>}
        <div className="mt-auto pt-4">
          <Link href={card.stealHref} className="btn-brand relative z-10">
            {HOME_COPY.stealThisTrip}
          </Link>
        </div>
      </div>
    </article>
  )
}

/** Three steps. Each card is one link to the real thing, and nothing in it looks like a box to type in. */
function HowItWorks({ picture }: { picture: FeaturedCard | null }) {
  return (
    <section aria-labelledby="how-heading" className="bg-brand-tint">
      <div className="mx-auto max-w-6xl px-6 py-14 sm:py-20">
        <h2 id="how-heading" className="brand-heading text-3xl sm:text-4xl">
          {HOME_COPY.how}
        </h2>
        <ol className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-3">
          <Step number={1} href={START_PATH} title={HOME_COPY.step1} text={HOME_COPY.step1Text}>
            <p className="flex flex-wrap gap-x-5 gap-y-2 text-brand-muted">
              <span className="inline-flex items-center gap-2">
                <Plane className="h-5 w-5" aria-hidden="true" /> a trip
              </span>
              <span className="inline-flex items-center gap-2">
                <Moon className="h-5 w-5" aria-hidden="true" /> a night out
              </span>
            </p>
          </Step>
          <Step number={2} href={START_PATH} title={HOME_COPY.step2} text={HOME_COPY.step2Text}>
            <p className="break-all font-mono text-sm text-brand-ink">{EXAMPLE_LINK}</p>
            <p className="mt-3 text-sm text-brand-muted">
              they answer{" "}
              {HOME_COPY.answers.map((answer, i) => (
                <span key={answer}>
                  {i > 0 && " · "}
                  <span className="font-semibold text-brand-ink">{answer}</span>
                </span>
              ))}
            </p>
          </Step>
          <Step number={3} href={DISCOVER_PATH} title={HOME_COPY.step3} text={HOME_COPY.step3Text}>
            {picture && (
              <figure>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={picture.image.src}
                  srcSet={picture.image.srcSet ?? undefined}
                  sizes={picture.image.srcSet ? FEATURED_SIZES : undefined}
                  width={picture.image.width}
                  height={picture.image.height}
                  alt={picture.image.alt}
                  loading="lazy"
                  decoding="async"
                  className="aspect-[4/3] w-full rounded-2xl border-2 border-brand-ink object-cover"
                />
                <figcaption className="mt-2 text-sm text-brand-muted">{picture.title}</figcaption>
              </figure>
            )}
          </Step>
        </ol>
      </div>
    </section>
  )
}

function Step({
  number,
  href,
  title,
  text,
  children,
}: {
  number: number
  href: string
  title: string
  text: string
  children: React.ReactNode
}) {
  return (
    <li className="min-w-0">
      <Link href={href} className="brand-card brand-card-link flex h-full flex-col p-5 focus-visible:outline-none">
        <span className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-ink text-sm font-bold text-white"
          >
            {number}
          </span>
          <span className="brand-heading text-2xl">{title}</span>
        </span>
        <span className="mt-2 block text-brand-muted">{text}</span>
        <span className="mt-4 block">{children}</span>
      </Link>
    </li>
  )
}

function Bottom() {
  return (
    <section aria-labelledby="bottom-heading" className="bg-brand">
      <div className="mx-auto max-w-3xl px-6 py-14 text-center sm:py-20">
        <h2 id="bottom-heading" className="sr-only">
          {HOME_COPY.start}
        </h2>
        <Link href={START_PATH} className="btn-on-brand">
          {HOME_COPY.start}
        </Link>
        <p className="mt-4 text-lg lowercase">{HOME_COPY.bottomLine}</p>
        <FoundersListSignup
          source="homepage"
          tone="brand"
          lowercase
          quiet
          label={HOME_COPY.emailLabel}
          hint={HOME_COPY.emailOptional}
          buttonLabel={HOME_COPY.emailButton}
          placeholder="you@example.com"
          className="mt-12"
        />
      </div>
    </section>
  )
}
