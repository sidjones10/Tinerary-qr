"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import Link from "next/link"
import { AppHeader } from "@/components/app-header"
import { Asterisk, Check, Link2, MapPin, Pencil, Plus, Share } from "lucide-react"
import { DiscoverCard, DiscoverCardSkeleton } from "@/components/discover/discover-card"
import { StartLink } from "@/components/start/start-link"
import { PRIVATE_PROFILE_BODY, PRIVATE_PROFILE_TITLE } from "@/lib/profile-privacy"
import { authorHref, followSigninHref, followSignupHref, getAuthorProfile, type AuthorProfile } from "@/lib/author-profile"
import type { CardKind } from "@/lib/discover"
import { followUser, isFollowing, unfollowUser } from "@/lib/follow-service"
import {
  PROFILE_FIRST_CARDS,
  countText,
  emptyOtherText,
  emptyOwnerCta,
  emptyOwnerTitle,
  firstNameLower,
  handleText,
  initials,
  mostStolenId,
  profileStats,
  profileViewer,
  seeAllText,
  tabCards,
  type AuteurSeason,
  type ProfileViewer,
} from "@/lib/profile-page"
import { publicOrigin } from "@/lib/trip-link"
import { cn } from "@/lib/utils"
import { useAuth } from "@/providers/auth-provider"

const PRIMARY =
  "bg-brand flex h-[52px] w-full items-center justify-center gap-2 rounded-full font-display text-lg font-bold text-brand-ink disabled:opacity-60"
const OUTLINE =
  "flex h-[52px] w-full items-center justify-center gap-2 rounded-full border-2 border-brand-ink bg-white font-display text-lg font-bold text-brand-ink hover:bg-brand-tint disabled:opacity-60"
const TEXT_LINK = "inline-flex min-h-[44px] items-center text-[15px] font-semibold underline underline-offset-[3px]"
const CARD_GRID = "grid list-none grid-cols-[repeat(auto-fill,minmax(min(280px,100%),1fr))] gap-6 p-0"

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

/** Copies the profile address; the label says so. */
function useCopyLink(userId: string) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), [])
  const url = () => `${publicOrigin()}${authorHref(userId)}`
  const copy = async () => {
    setCopied(await copyText(url()))
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setCopied(false), 4000)
  }
  return { copied, copy, url }
}

/** Top right of the page: "sign in" for a guest, otherwise share (or copy link where there is no share sheet). */
function TopAction({ viewer, userId, name }: { viewer: ProfileViewer; userId: string; name: string }) {
  const [nativeShare, setNativeShare] = useState(false)
  const { copied, copy, url } = useCopyLink(userId)
  useEffect(() => setNativeShare(typeof navigator !== "undefined" && typeof navigator.share === "function"), [])

  if (viewer === "guest") {
    return (
      <Link href={followSigninHref(userId)} className={cn(TEXT_LINK, "pl-3")}>
        sign in
      </Link>
    )
  }
  const onClick = async () => {
    if (!nativeShare) return copy()
    try {
      await navigator.share({ title: name, url: url() })
    } catch {
      // Closing the share sheet is not an error.
    }
  }
  return (
    <button type="button" onClick={onClick} className="inline-flex h-11 items-center gap-1.5 pl-3 text-[15px] font-semibold">
      {nativeShare ? (
        <Share className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
      ) : copied ? (
        <Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" />
      ) : (
        <Link2 className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
      )}
      {nativeShare ? "share" : copied ? "link copied" : "copy link"}
      <span role="status" className="sr-only">
        {copied ? "link copied to your clipboard." : ""}
      </span>
    </button>
  )
}

/** The row above the profile: only the owner's or visitor's action now that the site header holds the logo. */
function TopBar({ children }: { children?: ReactNode }) {
  if (!children) return null
  return <div className="flex min-h-[44px] items-center justify-end">{children}</div>
}

function AvatarCircle({ profile, className }: { profile: AuthorProfile; className: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "flex flex-none items-center justify-center overflow-hidden rounded-full border-2 border-brand-ink font-display font-bold",
        className,
      )}
    >
      {profile.avatarUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={profile.avatarUrl} alt="" className="h-full w-full object-cover" />
      ) : (
        initials(profile.name)
      )}
    </div>
  )
}

function AuteurBadge({ season, onGradient = false }: { season: AuteurSeason; onGradient?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex h-[30px] items-stretch self-start overflow-hidden rounded-full border-2 border-brand-ink bg-white text-[13px] font-bold",
        onGradient ? "shadow-[3px_3px_0_var(--brand-ink)]" : "shadow-[3px_3px_0_var(--brand-pink)]",
      )}
    >
      <span className="inline-flex items-center gap-[5px] bg-brand-ink pl-2 pr-[9px] text-white">
        <Asterisk className="h-3.5 w-3.5" strokeWidth={3} aria-hidden="true" />
        auteur
      </span>
      <span className="inline-flex items-center pl-[9px] pr-[11px]">{season.short}</span>
    </span>
  )
}

function HandleLine({ profile, className }: { profile: AuthorProfile; className?: string }) {
  const handle = handleText(profile.username)
  if (!handle && !profile.city) return null
  return (
    <p className={cn("flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-semibold", className)}>
      {handle && <span className="break-all">{handle}</span>}
      {profile.city && (
        <span className="inline-flex items-center gap-1 lowercase">
          <MapPin className="h-3.5 w-3.5 flex-none" strokeWidth={2.5} role="img" aria-label="city" />
          {profile.city}
        </span>
      )}
    </p>
  )
}

/** Direction B: the compact header every profile gets. */
function CompactIdentity({ profile }: { profile: AuthorProfile }) {
  return (
    <div className="flex items-center gap-3.5">
      <AvatarCircle profile={profile} className="h-16 w-16 bg-brand-soft text-[23px] shadow-[4px_4px_0_var(--brand-pink)]" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h1 className="break-words font-display text-[26px] font-bold lowercase leading-[1.15] tracking-[-0.02em] lg:text-[32px]">
          {profile.name}
        </h1>
        <HandleLine profile={profile} className="text-sm leading-5 text-brand-muted" />
      </div>
    </div>
  )
}

/** Direction A's gradient header, for auteurs only. */
function AuteurHeader({ profile, season, action }: { profile: AuthorProfile; season: AuteurSeason; action: ReactNode }) {
  return (
    <div className="bg-brand rounded-b-[28px] px-5 pb-[26px] pt-3 lg:px-[5%]">
      <div className="mx-auto flex max-w-[1120px] flex-col gap-5">
        <TopBar>{action}</TopBar>
        <div className="flex flex-wrap items-center gap-x-[18px] gap-y-3.5">
          <AvatarCircle profile={profile} className="h-[72px] w-[72px] bg-white text-[26px] shadow-[4px_4px_0_var(--brand-ink)]" />
          <div className="flex min-w-0 flex-[1_1_280px] flex-col gap-1.5">
            <AuteurBadge season={season} onGradient />
            <h1 className="mt-1 break-words font-display text-4xl font-bold lowercase leading-[1.1] tracking-[-0.02em] lg:text-[44px]">
              {profile.name}
            </h1>
            <HandleLine profile={profile} className="text-[15px] leading-[22px]" />
            <p className="text-[13px] font-semibold leading-[18px]">{season.line}</p>
          </div>
        </div>
      </div>
    </div>
  )
}

function Stats({ made, stolen }: { made: number; stolen: number }) {
  const box = "flex flex-col gap-0.5 rounded-[18px] border-2 border-brand-ink bg-white px-3.5 py-3 shadow-[4px_4px_0_var(--brand-ink)]"
  return (
    <dl className="grid grid-cols-2 gap-3 pr-1">
      {[
        { value: made, label: "trips made" },
        { value: stolen, label: "times stolen" },
      ].map((stat) => (
        <div key={stat.label} className={box}>
          <dd className="font-display text-3xl font-bold leading-[34px]">{countText(stat.value)}</dd>
          <dt className="order-last text-[13px] font-semibold leading-[18px] text-brand-muted">{stat.label}</dt>
        </div>
      ))}
    </dl>
  )
}

/**
 * Fixed to the bottom of a phone screen; the page leaves a gap of the bar's
 * own height at its end so nothing hides behind it. In the desktop column it
 * is inline.
 */
function ActionBar({ children, onHeight }: { children: ReactNode; onHeight: (height: number) => void }) {
  const bar = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = bar.current
    if (!el) return
    const measure = () => onHeight(el.offsetHeight)
    measure()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [onHeight])
  return (
    <div
      ref={bar}
      className="fixed inset-x-0 bottom-0 z-30 flex flex-col gap-3 border-t border-brand-line bg-white px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4 lg:static lg:z-auto lg:border-0 lg:p-0"
    >
      {children}
    </div>
  )
}

/** follow / following, with the sign-up prompt a guest gets. */
function FollowAction({ profile, viewerId }: { profile: AuthorProfile; viewerId: string | null }) {
  const first = firstNameLower(profile.name)
  const [following, setFollowing] = useState<boolean | null>(viewerId ? null : false)
  const [busy, setBusy] = useState(false)
  const [prompt, setPrompt] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!viewerId) return
    let cancelled = false
    isFollowing(viewerId, profile.id).then((result) => !cancelled && setFollowing(!!(result.success && result.isFollowing)))
    return () => {
      cancelled = true
    }
  }, [viewerId, profile.id])

  const toggle = async () => {
    if (!viewerId) {
      setPrompt(true)
      return
    }
    if (busy || following === null) return
    setBusy(true)
    setFailed(false)
    const result = following ? await unfollowUser(viewerId, profile.id) : await followUser(viewerId, profile.id)
    if (result.success) setFollowing(!following)
    else setFailed(true)
    setBusy(false)
  }

  return (
    <>
      {prompt && (
        <div className="mb-1 mr-1 flex flex-col gap-2 rounded-[22px] border-2 border-brand-ink bg-white p-4 shadow-[4px_4px_0_var(--brand-ink)]">
          <h2 className="font-display text-xl font-bold leading-[25px]">make an account to follow {first}</h2>
          <p className="text-sm leading-5 text-brand-muted">it’s free. then you can steal these trips too.</p>
          <Link
            href={followSignupHref(profile.id)}
            className="bg-brand mt-1.5 flex h-12 items-center justify-center rounded-full font-display text-[17px] font-bold text-brand-ink"
          >
            sign up
          </Link>
          <div className="flex items-center justify-between">
            <Link href={followSigninHref(profile.id)} className={TEXT_LINK}>
              i have an account
            </Link>
            <button type="button" onClick={() => setPrompt(false)} className="h-11 pl-3 text-[15px] font-semibold text-brand-muted">
              not now
            </button>
          </div>
        </div>
      )}
      {following ? (
        <button type="button" aria-pressed="true" onClick={toggle} disabled={busy} className={OUTLINE}>
          <Check className="h-[18px] w-[18px]" strokeWidth={3} aria-hidden="true" />
          following {first}
        </button>
      ) : (
        <button type="button" aria-pressed="false" onClick={toggle} disabled={busy || following === null} className={PRIMARY}>
          <Plus className="h-[18px] w-[18px]" strokeWidth={3} aria-hidden="true" />
          follow {first}
        </button>
      )}
      <p role="status" className={following || failed ? "text-center text-[13px] leading-[18px] text-brand-muted" : "sr-only"}>
        {failed ? "that didn’t save. try again." : following ? `new trips from ${first} land in your feed.` : ""}
      </p>
    </>
  )
}

function OwnerAction({ userId }: { userId: string }) {
  const { copied, copy } = useCopyLink(userId)
  return (
    <div className="grid grid-cols-2 gap-3">
      <Link href="/settings?section=profile" className={cn(OUTLINE, "text-[17px]")}>
        <Pencil className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
        edit profile
      </Link>
      <button type="button" onClick={copy} className={cn(OUTLINE, "border-brand-line text-[17px]")}>
        {copied ? (
          <Check className="h-4 w-4" strokeWidth={3} aria-hidden="true" />
        ) : (
          <Link2 className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
        )}
        {copied ? "link copied" : "copy link"}
      </button>
      <span role="status" className="sr-only">
        {copied ? "link copied to your clipboard." : ""}
      </span>
    </div>
  )
}

function Trips({ profile, viewer, viewerId }: { profile: AuthorProfile; viewer: ProfileViewer; viewerId: string | null }) {
  const [tab, setTab] = useState<CardKind>("trip")
  const [all, setAll] = useState(false)
  const byTab = { trip: tabCards(profile.cards, "trip"), event: tabCards(profile.cards, "event") }
  const cards = byTab[tab]
  const top = mostStolenId(cards)
  const shown = all ? cards : cards.slice(0, PROFILE_FIRST_CARDS)
  const first = firstNameLower(profile.name)

  return (
    <section aria-label="trips and events" className="flex min-w-0 flex-col gap-4">
      <div role="group" aria-label="show" className="grid grid-cols-2 gap-2.5 lg:max-w-[390px]">
        {(["trip", "event"] as const).map((kind) => (
          <button
            key={kind}
            type="button"
            aria-pressed={tab === kind}
            onClick={() => {
              setTab(kind)
              setAll(false)
            }}
            className={cn(
              "flex h-11 items-center justify-center gap-2 rounded-full border-2 font-display text-base font-bold",
              tab === kind ? "bg-brand border-brand-ink" : "border-brand-line bg-white hover:bg-brand-tint",
            )}
          >
            {kind}s <span className="font-sans text-[13px] font-semibold">{byTab[kind].length}</span>
          </button>
        ))}
      </div>

      {!profile.visible ? (
        <p className="rounded-[22px] border-2 border-dashed border-brand-ink p-6 text-[15px] leading-[22px] text-brand-muted">
          {first || "this person"} keeps their trips private.
        </p>
      ) : cards.length === 0 && viewer === "owner" ? (
        <div className="flex flex-col gap-3 rounded-[22px] border-2 border-dashed border-brand-ink p-6">
          <h2 className="font-display text-[28px] font-bold leading-8">{emptyOwnerTitle(tab)}</h2>
          <p className="text-base leading-6 text-brand-muted">
            pick a starter, add your stops, send one link to the group chat. then see who steals it.
          </p>
          <StartLink className={cn(PRIMARY, "mt-2 h-14")}>
            <Plus className="h-[18px] w-[18px]" strokeWidth={3} aria-hidden="true" />
            {emptyOwnerCta(tab)}
          </StartLink>
        </div>
      ) : cards.length === 0 ? (
        <p className="rounded-[22px] border-2 border-dashed border-brand-ink p-6 text-[15px] leading-[22px] text-brand-muted">
          {emptyOtherText(tab, first)}
        </p>
      ) : (
        <>
          <ul className={CARD_GRID}>
            {shown.map((card) => (
              <li key={card.id} className="flex min-w-0 pb-1 pr-1">
                <DiscoverCard
                  card={card}
                  viewerId={viewerId}
                  hideAuthor
                  badge={card.id === top ? "most stolen" : undefined}
                  ownerEdit={viewer === "owner"}
                  className="w-full"
                />
              </li>
            ))}
          </ul>
          {!all && cards.length > shown.length && (
            <button type="button" onClick={() => setAll(true)} className={cn(TEXT_LINK, "self-start text-base")}>
              {seeAllText(cards.length, tab)}
            </button>
          )}
        </>
      )}
    </section>
  )
}

function Loading() {
  const block = "brand-skeleton block"
  return (
    <div className="mx-auto max-w-[1120px] px-5 lg:px-[5%]" role="status" aria-label="loading profile">
      <div className="py-3">
        <TopBar />
      </div>
      <div className="grid gap-x-12 gap-y-6 lg:grid-cols-[350px_minmax(0,1fr)]">
        <div aria-hidden="true" className="flex flex-col gap-4">
          <div className="flex items-center gap-3.5">
            <span className={cn(block, "h-16 w-16 flex-none rounded-full")} />
            <div className="flex flex-1 flex-col gap-2.5">
              <span className={cn(block, "h-6 w-[70%] rounded-xl")} />
              <span className={cn(block, "h-3 w-1/2")} />
            </div>
          </div>
          <span className={cn(block, "h-3.5")} />
          <span className={cn(block, "h-3.5 w-3/5")} />
          <div className="grid grid-cols-2 gap-3">
            <span className={cn(block, "h-[78px] rounded-[18px]")} />
            <span className={cn(block, "h-[78px] rounded-[18px]")} />
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <p className="flex items-center gap-2.5 text-[15px] font-semibold">
            <span
              aria-hidden="true"
              className="h-[18px] w-[18px] animate-spin rounded-full border-[3px] border-brand-ink border-r-transparent motion-reduce:animate-none"
            />
            loading profile…
          </p>
          <div className={CARD_GRID}>
            <DiscoverCardSkeleton />
            <DiscoverCardSkeleton />
          </div>
        </div>
      </div>
    </div>
  )
}

/**
 * A person's public page: who they are, what they have made, and a way to
 * follow them. Guests, members and the owner all get this page; only the
 * pinned action and the button on each card change.
 */
export function PublicProfile({ userId }: { userId: string }) {
  const { user, isLoading: authLoading } = useAuth()
  const viewerId = user?.id ?? null
  const [profile, setProfile] = useState<AuthorProfile | null | undefined>(undefined)
  const [barHeight, setBarHeight] = useState(85)

  useEffect(() => {
    if (authLoading) return
    let cancelled = false
    getAuthorProfile(userId, viewerId)
      .then((result) => !cancelled && setProfile(result))
      .catch(() => !cancelled && setProfile(null))
    return () => {
      cancelled = true
    }
  }, [userId, viewerId, authLoading])

  useEffect(() => {
    if (profile) document.title = profile.visible ? `${profile.name} | Tinerary` : "private profile | Tinerary"
  }, [profile])

  if (profile === undefined) {
    return (
      <div className="brand-page min-h-dvh pb-10">
        <Loading />
      </div>
    )
  }

  if (profile === null) {
    return (
      <div className="brand-page min-h-dvh">
      <AppHeader />
        <div className="mx-auto max-w-[1120px] px-5 py-3 lg:px-[5%]">
          <TopBar />
          <div className="mx-auto mt-10 flex max-w-xl flex-col items-start gap-3 rounded-[22px] border-2 border-dashed border-brand-ink p-6">
            <h1 className="font-display text-[28px] font-bold leading-8">we can’t find that person</h1>
            <p className="text-brand-muted">the profile may be private or no longer here.</p>
            <Link href="/discover" className={cn(PRIMARY, "mt-2 h-14")}>
              open discover
            </Link>
          </div>
        </div>
      </div>
    )
  }

  const viewer = profileViewer(viewerId, profile.id)
  const stats = profileStats(profile.cards)
  if (!profile.visible) {
    return (
      <div className="brand-page min-h-dvh">
        <AppHeader />
        <div className="mx-auto max-w-[1120px] px-5 py-3 lg:px-[5%]">
          <TopBar />
          <div className="mx-auto mt-10 flex max-w-xl flex-col items-start gap-3 rounded-[22px] border-2 border-dashed border-brand-ink p-6">
            <h1 className="font-display text-[28px] font-bold leading-8">{PRIVATE_PROFILE_TITLE}</h1>
            <p className="text-brand-muted">{PRIVATE_PROFILE_BODY}</p>
            <Link href="/discover" className={cn(PRIMARY, "mt-2 h-14")}>
              open discover
            </Link>
          </div>
        </div>
      </div>
    )
  }

  const action = <TopAction viewer={viewer} userId={profile.id} name={profile.name} />

  const about = (
    <>
      {!profile.auteur && <CompactIdentity profile={profile} />}
      {profile.bio ? (
        <p className="whitespace-pre-line break-words text-base leading-[23px]">{profile.bio}</p>
      ) : (
        viewer === "owner" && (
          <Link href="/settings?section=profile" className={cn(TEXT_LINK, "gap-1.5 self-start")}>
            <Plus className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
            add a bio and your city
          </Link>
        )
      )}
      <Stats made={stats.made} stolen={stats.stolen} />
    </>
  )

  return (
    <div className="brand-page min-h-dvh">
      <AppHeader />
      {profile.auteur && <AuteurHeader profile={profile} season={profile.auteur} action={action} />}
      <main className="mx-auto max-w-[1120px] px-5 pb-10 lg:px-[5%]">
        {profile.auteur ? <div className="h-5" /> : <div className="py-3"><TopBar>{action}</TopBar></div>}
        <div className="grid gap-x-12 gap-y-6 lg:grid-cols-[350px_minmax(0,1fr)] lg:items-start">
          <div className="flex min-w-0 flex-col gap-4">
            {about}
            <ActionBar onHeight={setBarHeight}>
              {viewer === "owner" ? <OwnerAction userId={profile.id} /> : <FollowAction profile={profile} viewerId={viewerId} />}
            </ActionBar>
          </div>
          <Trips profile={profile} viewer={viewer} viewerId={viewerId} />
        </div>
        <div aria-hidden="true" className="lg:hidden" style={{ height: barHeight }} />
      </main>
    </div>
  )
}
