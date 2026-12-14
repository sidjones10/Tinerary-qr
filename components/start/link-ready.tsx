"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import Link from "next/link"
import { failureText, kindNoun, linkPath, linkText, NO_DATE, shareVisibilitySwitch, START_HREF, toVisibility, visibilityNote, type SendFailure, type ShareCard, type Visibility } from "@/lib/start-flow"
import { Spinner, Wordmark } from "@/components/start/start-chrome"
import { ADD_PEOPLE_LINE, emailItHref } from "@/components/add-people-sheet"

const FOCUS = "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-ink"

function Icon({ children, size = 22, width = 2 }: { children: ReactNode; size?: number; width?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="flex-none">
      {children}
    </svg>
  )
}

const COPY = (
  <>
    <rect x="8" y="8" width="12" height="12" rx="2.5" />
    <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
  </>
)

const MAIL = (
  <>
    <rect x="3" y="5" width="18" height="14" rx="2.5" />
    <path d="M3.5 6.5l8.5 6.5 8.5-6.5" />
  </>
)

const SECONDARY =
  "flex min-h-[56px] min-w-[min(100%,8em)] flex-1 items-center justify-center gap-2 rounded-full border-2 border-brand-ink bg-white px-4 font-display text-lg font-bold text-brand-ink disabled:cursor-default disabled:opacity-40 md:min-h-[60px]"

function Header({ status }: { status: string }) {
  return (
    <div className="flex min-h-[44px] flex-wrap items-center justify-between gap-2">
      <Wordmark className="!text-xl md:!text-2xl" />
      <span className="text-[13px] font-semibold text-brand-muted md:text-sm">{status}</span>
    </div>
  )
}

/** The card friends see first. `footer` is the phone's link row, or "no link yet". */
function Card({ card, footer }: { card: ShareCard; footer?: ReactNode }) {
  const trip = card.kind === "trip"
  return (
    <div className="flex flex-col overflow-hidden rounded-3xl border-2 border-brand-ink">
      <div className="bg-brand flex min-h-[132px] flex-col justify-between gap-4 p-4">
        <span className="inline-flex h-[26px] items-center gap-[5px] self-start rounded-full bg-white pl-[7px] pr-2.5 text-xs font-bold text-brand-ink">
          <Icon size={15}>
            {trip ? (
              <>
                <circle cx="12" cy="12" r="9" />
                <path d="M15.5 8.5l-2 5-5 2 2-5z" />
              </>
            ) : (
              <>
                <rect x="3.5" y="5" width="17" height="15" rx="3" />
                <path d="M3.5 10h17M8 3v4M16 3v4" />
              </>
            )}
          </Icon>
          {kindNoun(card.kind)}
        </span>
        <span className="font-display text-[28px] font-bold leading-8 tracking-[-0.01em] text-brand-ink [overflow-wrap:anywhere]">{card.title}</span>
      </div>
      <div className="flex flex-col gap-1 px-4 pb-4 pt-3.5">
        <span className="text-sm font-semibold leading-5">{card.dateLine}</span>
        <span className="text-[13px] leading-[18px] text-brand-muted">{card.countLine}</span>
        {footer}
      </div>
    </div>
  )
}

export interface LinkReadyProps {
  state: "sending" | "ready" | "failed"
  card: ShareCard
  /** The full link, once there is one. */
  url?: string
  /** The trip's id, for its cards. */
  id?: string
  failure?: SendFailure
  onRetry?: () => void
  onBack?: () => void
  /** Called when the link is copied or shared. */
  onShared?: () => void
  /** Story 62: the one-tap switch between public and private. Throws when it did not save. */
  onVisibilityChange?: (next: Visibility) => Promise<void>
}

/**
 * After "add people": the card friends will see, the link, and what to do
 * next. Also the wait while the link is made, and the screen for when it
 * could not be.
 */
export function LinkReady({ state, card, url = "", id = "", failure = "other", onRetry, onBack, onShared, onVisibilityChange }: LinkReadyProps) {
  const [copied, setCopied] = useState(false)
  const [switching, setSwitching] = useState(false)
  const [switchError, setSwitchError] = useState("")
  const visibility = toVisibility(card.visibility)
  const flip = async () => {
    if (!onVisibilityChange || switching) return
    setSwitching(true)
    setSwitchError("")
    try {
      await onVisibilityChange(visibility === "public" ? "private" : "public")
    } catch {
      setSwitchError(typeof navigator !== "undefined" && navigator.onLine === false ? "you’re offline. check your connection, then try again." : "that’s on us, not you. try again in a minute.")
    } finally {
      setSwitching(false)
    }
  }
  const [note, setNote] = useState("")
  const [canShare, setCanShare] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const noun = kindNoun(card.kind)

  useEffect(() => {
    // The share sheet only exists on some devices; the button is offered where it does.
    setCanShare(typeof navigator !== "undefined" && typeof navigator.share === "function")
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setNote("link copied. go paste it.")
      onShared?.()
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => {
        setCopied(false)
        setNote("")
      }, 2400)
    } catch {
      setCopied(false)
      setNote("that didn’t copy. press and hold the link to copy it.")
    }
  }

  const share = async () => {
    try {
      await navigator.share({ title: card.title, url })
      onShared?.()
    } catch {
      // closed without sharing
    }
  }

  if (state === "failed") {
    const text = failureText(failure, card.kind)
    return (
      <div className="brand-page min-h-screen px-5 pb-7 pt-3 md:px-[5%] md:pb-10 md:pt-6">
        <div className="mx-auto flex max-w-[1040px] flex-col gap-4">
          <Header status="not sent" />
          <main className="mx-auto flex w-full max-w-[520px] flex-col gap-3.5 md:mt-6">
            <div role="alert" className="flex flex-col gap-2.5 rounded-3xl border-2 border-brand-ink bg-brand-tint p-5">
              <span className="flex items-center gap-1.5 text-[13px] font-bold leading-[18px]">
                <Icon size={18} width={2.2}>
                  <path d="M12 4l9 16H3z" />
                  <path d="M12 10v4M12 17v.5" />
                </Icon>
                not sent
              </span>
              <h1 className="font-display text-[32px] font-bold leading-[37px] tracking-[-0.02em]">that didn’t send</h1>
              <p className="text-[15px] leading-[22px]">{text.body}</p>
            </div>
            <button type="button" onClick={onRetry} className={`bg-brand flex h-16 items-center justify-center gap-2.5 rounded-full border-0 font-display text-xl font-bold text-brand-ink hover:brightness-95 ${FOCUS}`}>
              <Icon size={20} width={2.5}>
                <path d="M4 12a8 8 0 0 1 14-5.3L20 9M20 4v5h-5M20 12a8 8 0 0 1-14 5.3L4 15M4 20v-5h5" />
              </Icon>
              try again
            </button>
            <button type="button" onClick={onBack} className={`flex h-14 items-center justify-center gap-2 rounded-full border-2 border-brand-ink bg-white text-base font-semibold text-brand-ink ${FOCUS}`}>
              <Icon size={18} width={2.5}>
                <path d="M15 5l-7 7 7 7" />
              </Icon>
              back to your {noun}
            </button>
            <p className="text-center text-[13px] leading-[18px] text-brand-muted">{text.hint}</p>
            <Card card={card} footer={<span className="mt-2.5 border-t border-brand-line pt-3 text-[13px] font-semibold leading-[18px]">no link yet</span>} />
          </main>
        </div>
      </div>
    )
  }

  const ready = state === "ready"
  const shown = linkText(url)
  const linkValue = ready ? (
    <span className="select-all font-display text-xl font-bold leading-[26px] [overflow-wrap:anywhere] md:text-[26px] md:leading-[34px]">{shown}</span>
  ) : (
    <span aria-hidden="true" className="block h-[26px] w-[70%] animate-pulse rounded-lg bg-[var(--brand-disabled)] md:h-[34px]" />
  )
  const next: { href: string; label: string; detail: string; icon: ReactNode }[] = [
    {
      href: linkPath(url),
      label: `view your ${noun}`,
      detail: "see it the way your friends will.",
      icon: (
        <>
          <path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z" />
          <circle cx="12" cy="12" r="2.5" />
        </>
      ),
    },
    {
      href: `/itinerary/${id}/print`,
      label: "print cards",
      detail: "pocket cards to hand out.",
      icon: (
        <>
          <path d="M7 9V4h10v5M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2" />
          <rect x="7" y="14" width="10" height="6" rx="1" />
        </>
      ),
    },
    { href: START_HREF, label: "start another", detail: "a new trip or event.", icon: <path d="M12 5v14M5 12h14" /> },
  ]

  return (
    <div className="brand-page min-h-screen px-5 pb-6 pt-3 md:px-[5%] md:pb-10 md:pt-6">
      <div className="mx-auto flex max-w-[1040px] flex-col gap-2 md:gap-8">
        <Header status={ready ? "link ready" : "sending"} />
        <main className="flex flex-col gap-3.5 md:flex-row md:flex-wrap md:items-start md:gap-10">
          {/* Phone: the heading sits above the card. Desktop: beside it. */}
          <div className="flex flex-col gap-3.5 md:hidden">
            <Heading ready={ready} phone />
          </div>
          <div className="min-w-0 md:max-w-[440px] md:flex-[1_1_340px]">
            <Card
              card={card}
              footer={
                <div className="mt-2.5 flex flex-col gap-1 border-t border-brand-line pt-3 md:hidden">
                  <span className="text-[13px] font-semibold leading-[18px] text-brand-muted">your link</span>
                  {linkValue}
                </div>
              }
            />
          </div>
          <div className="flex min-w-0 flex-col gap-3.5 md:flex-[999_1_420px] md:gap-4">
            <div className="hidden flex-col gap-4 md:flex">
              <Heading ready={ready} />
              <div className="flex flex-col gap-1 rounded-[22px] border-2 border-brand-ink px-5 py-4">
                <span className="text-[13px] font-semibold leading-[18px] text-brand-muted">your link</span>
                {linkValue}
              </div>
            </div>
            <button
              type="button"
              disabled={!ready}
              onClick={copy}
              className={`flex h-16 w-full min-w-0 items-center justify-center gap-2.5 rounded-full border-0 font-display text-xl font-bold disabled:cursor-default disabled:opacity-40 md:h-[72px] md:text-[22px] ${FOCUS} ${
                !ready ? "bg-[var(--brand-disabled)] text-brand-ink" : copied ? "bg-brand-ink text-white" : "bg-brand text-brand-ink hover:brightness-95"
              }`}
            >
              {copied ? (
                <>
                  <Icon width={3}>
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </Icon>
                  copied
                </>
              ) : (
                <>
                  <Icon width={2.5}>{COPY}</Icon>
                  copy link
                </>
              )}
            </button>
            <div className="flex flex-wrap gap-2.5">
              {canShare && (
                <button type="button" disabled={!ready} onClick={share} className={`${SECONDARY} ${FOCUS}`}>
                  <Icon size={20} width={2.5}>
                    <path d="M12 15V4M8 8l4-4 4 4M5 12v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
                  </Icon>
                  share
                </button>
              )}
              {ready ? (
                <a href={emailItHref(card.title, url, { dates: card.dateLine === NO_DATE ? "" : card.dateLine, place: card.place })} onClick={() => onShared?.()} className={`${SECONDARY} no-underline ${FOCUS}`}>
                  <Icon size={20} width={2.5}>{MAIL}</Icon>
                  email it
                </a>
              ) : (
                <span aria-disabled="true" className={`${SECONDARY} opacity-40`}>
                  <Icon size={20} width={2.5}>{MAIL}</Icon>
                  email it
                </span>
              )}
            </div>
            <p className="text-center text-sm leading-5 text-brand-muted md:text-left">{ADD_PEOPLE_LINE}</p>
            {ready && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[18px] border-[1.5px] border-brand-line px-3.5 py-2">
                <p className="flex min-w-0 flex-[1_1_14em] items-center gap-2 text-sm leading-snug text-brand-ink">
                  <Icon size={18}>
                    {visibility === "public" ? (
                      <>
                        <circle cx="12" cy="12" r="9" />
                        <path d="M15.5 8.5l-2 5-5 2 2-5z" />
                      </>
                    ) : (
                      <>
                        <rect x="5" y="11" width="14" height="9" rx="2.5" />
                        <path d="M8 11V8a4 4 0 0 1 8 0v3" />
                      </>
                    )}
                  </Icon>
                  <span role="status">{visibilityNote(visibility)}</span>
                </p>
                {onVisibilityChange && (
                  <button
                    type="button"
                    onClick={() => void flip()}
                    disabled={switching}
                    className={`inline-flex min-h-[44px] flex-none items-center text-sm font-semibold leading-snug text-brand-ink underline underline-offset-[3px] disabled:opacity-60 ${FOCUS}`}
                  >
                    {switching ? "saving…" : shareVisibilitySwitch(visibility)}
                  </button>
                )}
                {switchError && (
                  <p role="alert" className="w-full text-[13px] font-semibold leading-snug">
                    {switchError}
                  </p>
                )}
              </div>
            )}
            <p role="status" className="min-h-[20px] text-center text-sm font-semibold leading-5 md:text-left">
              {note}
            </p>
            {ready && (
              <>
                <nav aria-label="what next" className="grid grid-cols-3 gap-2.5 md:flex md:flex-col">
                  {next.map((item) => (
                    <Link
                      key={item.label}
                      href={item.href}
                      className={`flex min-h-[92px] flex-col items-center justify-center gap-2 rounded-[18px] border-[1.5px] border-brand-line px-1.5 py-2.5 text-center text-brand-ink no-underline md:min-h-[60px] md:flex-row md:justify-start md:gap-3 md:px-3.5 md:py-2 md:text-left ${FOCUS}`}
                    >
                      <Icon>{item.icon}</Icon>
                      <span className="flex flex-col gap-0.5">
                        <span className="text-sm font-semibold leading-[18px] md:text-base md:leading-[22px]">{item.label}</span>
                        <span className="hidden text-[13px] leading-[18px] text-brand-muted md:block">{item.detail}</span>
                      </span>
                    </Link>
                  ))}
                </nav>
              </>
            )}
          </div>
        </main>
      </div>
    </div>
  )
}

function Heading({ ready, phone = false }: { ready: boolean; phone?: boolean }) {
  const h1 = "font-display text-[32px] font-bold leading-[37px] tracking-[-0.02em] md:text-5xl md:leading-[1.08]"
  if (!ready) {
    return (
      <>
        <h1 className={h1}>making your link…</h1>
        <p role="status" className="flex items-center gap-2.5 text-[15px] font-semibold leading-[22px]">
          <Spinner />
          hang on, this takes a second.
        </p>
      </>
    )
  }
  return (
    <>
      <h1 className={h1}>add your people</h1>
      <p className="text-[15px] leading-[22px] text-brand-muted md:text-[17px] md:leading-[26px]">
        {phone ? "this is what your friends will see when they open it." : "the card is what your friends will see when they open it."}
      </p>
    </>
  )
}
