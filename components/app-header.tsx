"use client"

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { Bell, Bookmark, ChevronDown, Compass, Home, LogIn, LogOut, Menu, Plus, Search, SlidersHorizontal, User, X } from "lucide-react"
import { StartLink } from "@/components/start/start-link"
import { requestNotificationPermission, useNotifications } from "@/hooks/use-notifications"
import {
  ALERTS,
  countLabel,
  countText,
  DISCOVER,
  EXPLORE,
  HEADER_COPY,
  headerName,
  isCurrent,
  PROFILE_MENU,
  SIGNED_IN_LINKS,
  SIGNED_IN_MENU,
  signInItem,
  type NavIcon,
  type NavItem,
} from "@/lib/app-nav"
import { fetchProfileName } from "@/lib/profile-name"
import { cn } from "@/lib/utils"
import { alertText } from "@/lib/alerts"
import { useAuth } from "@/providers/auth-provider"

const ICONS: Record<NavIcon, typeof Home> = {
  home: Home,
  discover: Compass,
  explore: Search,
  saved: Bookmark,
  alerts: Bell,
  profile: User,
  settings: SlidersHorizontal,
  "sign-in": LogIn,
}

const WORDMARK = "brand-wordmark inline-flex min-h-[44px] flex-none items-center no-underline"
const START = "bg-brand inline-flex min-h-[44px] items-center gap-1.5 rounded-full font-display font-bold"
const BAR_LINK = "inline-flex h-11 flex-none items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-[15px] font-semibold"
const ROW = "flex min-h-[48px] w-full items-center gap-3 rounded-[14px] px-3 text-left text-base font-semibold"
const PANEL = "absolute right-0 top-[calc(100%+12px)] z-50 flex flex-col rounded-[18px] border-2 border-brand-ink bg-white p-2 shadow-[4px_4px_0_var(--brand-ink)]"
const SKELETON = "brand-skeleton h-11 rounded-full"

function Icon({ name, className }: { name: NavIcon; className?: string }) {
  const Glyph = ICONS[name]
  return <Glyph className={cn("h-[18px] w-[18px] flex-none", className)} strokeWidth={2.25} aria-hidden="true" />
}

function Count({ unread }: { unread: number }) {
  const text = countText(unread)
  if (!text) return null
  return (
    <span
      aria-hidden="true"
      className="min-w-[20px] flex-none rounded-full bg-brand-ink px-1.5 text-center text-xs font-bold leading-5 text-white"
    >
      {text}
    </span>
  )
}

function Rule() {
  return <div aria-hidden="true" className="mx-3 my-2 h-[1.5px] bg-brand-line" />
}

/**
 * The one header, on every page that has one.
 *
 * On a phone: the logo, "start something" and a labelled "menu" button that
 * carries the unread count. There is no bottom tab bar, because trip,
 * profile and create screens pin their own action there. From desktop width:
 * the links sit in the bar, with "start something" at the far right.
 *
 * "start something" is never pushed off the screen. The wide bar is used
 * only while everything in it fits; when it does not (large text, a zoomed
 * browser, a long name), the links go into the menu and the bar becomes the
 * phone one. That one wraps onto more lines rather than hide a button.
 */

// The layout effect measures before paint; on the server there is nothing to measure.
const useBrowserLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect

export function AppHeader() {
  const pathname = usePathname() ?? "/"
  const router = useRouter()
  const { user, isLoading } = useAuth()
  const { notifications, unreadCount, markAsRead, markAllAsRead } = useNotifications(user?.id)
  const [open, setOpen] = useState<"menu" | "alerts" | "profile" | null>(null)
  const [name, setName] = useState("")
  const bar = useRef<HTMLElement>(null)
  const wideBar = useRef<HTMLElement>(null)
  // False when the wide bar's links, name and buttons need more room than the window has.
  const [fits, setFits] = useState(true)
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  const menuId = useId()
  const alertsId = useId()
  const profileId = useId()

  const userId = user?.id ?? null
  const unread = user ? unreadCount : 0
  const signIn = signInItem(pathname)

  useEffect(() => {
    if (!userId) {
      setName("")
      return
    }
    let cancelled = false
    requestNotificationPermission()
    fetchProfileName(userId)
      .then((found) => {
        if (!cancelled) setName(found)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [userId])

  // Anything open closes after moving to another page, on escape, and on a click outside the bar.
  useEffect(() => setOpen(null), [pathname])
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(null)
    const onDown = (event: PointerEvent) => {
      if (bar.current && !bar.current.contains(event.target as Node)) setOpen(null)
    }
    window.addEventListener("keydown", onKey)
    window.addEventListener("pointerdown", onDown)
    return () => {
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("pointerdown", onDown)
    }
  }, [open])

  // Whether the wide bar fits is measured, not guessed from the window's
  // width: text size settings change how wide the same words are. The wide
  // bar stays in the page (hidden) while it does not fit, so it can be
  // measured again when there is room.
  useBrowserLayoutEffect(() => {
    const nav = wideBar.current
    if (!nav) return
    const measure = () => setFits(nav.scrollWidth <= nav.clientWidth + 1)
    measure()
    if (typeof ResizeObserver === "undefined") return
    const watcher = new ResizeObserver(measure)
    watcher.observe(nav)
    for (const part of nav.querySelectorAll("*")) watcher.observe(part)
    document.fonts?.ready.then(measure).catch(() => {})
    return () => watcher.disconnect()
  }, [isLoading, userId, name, unread, pathname])

  const toggle = (which: "menu" | "alerts" | "profile") => setOpen((now) => (now === which ? null : which))

  const signOut = async () => {
    setOpen(null)
    try {
      const response = await fetch("/api/auth/signout", { method: "POST" })
      if (response.ok) {
        router.push("/auth")
        router.refresh()
      }
    } catch (error) {
      console.error("Sign out error:", error)
    }
  }

  const openAlert = async (alert: { id: string; is_read: boolean; link_url?: string }) => {
    if (!alert.is_read) await markAsRead(alert.id)
    setOpen(null)
    if (alert.link_url) router.push(alert.link_url)
  }

  const barLink = (item: NavItem, extra?: string) => {
    const current = isCurrent(pathname, item, userId)
    return (
      <Link
        key={item.key}
        href={item.href}
        aria-current={current ? "page" : undefined}
        className={cn(BAR_LINK, current ? "bg-brand" : "hover:bg-brand-tint", extra)}
      >
        <Icon name={item.key} />
        {item.label}
      </Link>
    )
  }

  const menuRow = (item: NavItem) => {
    const current = isCurrent(pathname, item, userId)
    const count = item.key === "alerts" ? unread : 0
    return (
      <li key={item.key}>
        <Link
          href={item.href}
          aria-current={current ? "page" : undefined}
          aria-label={count ? countLabel(item.label, count) : undefined}
          className={cn(ROW, current ? "bg-brand" : "hover:bg-brand-tint")}
        >
          <Icon name={item.key} className="h-5 w-5" />
          {item.label}
          {count > 0 && (
            <span className="ml-auto flex">
              <Count unread={count} />
            </span>
          )}
        </Link>
      </li>
    )
  }

  const signOutRow = (
    <button type="button" onClick={signOut} className={cn(ROW, "hover:bg-brand-tint")}>
      <LogOut className="h-5 w-5 flex-none" strokeWidth={2.25} aria-hidden="true" />
      sign out
    </button>
  )

  // Story 105: said only once the browser is checking, so it is never in the
  // server HTML a search engine reads.
  const checking = (
    <span role="status" className="sr-only">
      {mounted ? HEADER_COPY.checking : null}
    </span>
  )

  const recent = notifications.slice(0, 5)

  return (
    <header ref={bar} data-site-header className="brand-page relative z-40 border-b-2 border-brand-ink bg-white text-brand-ink">
      {/* Phone and tablet: logo, start something, menu. */}
      <nav
        aria-label="main"
        data-bar="compact"
        className={cn("flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 py-2 pl-3 pr-2.5", fits && "lg:hidden")}
      >
        <Link href="/" aria-label="tinerary, home" className={cn(WORDMARK, "text-xl")}>
          tinerary
        </Link>
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5">
          <StartLink className={cn(START, "min-w-0 px-[11px] py-1 text-sm leading-5")}>start something</StartLink>
          {isLoading ? (
            <>
              <span aria-hidden="true" className={cn(SKELETON, "w-[88px]")} />
              {checking}
            </>
          ) : (
            <button
              type="button"
              aria-expanded={open === "menu"}
              aria-controls={menuId}
              aria-label={open === "menu" ? "close menu" : countLabel("menu", unread)}
              onClick={() => toggle("menu")}
              className={cn(
                "inline-flex min-h-[44px] flex-none items-center gap-1 whitespace-nowrap rounded-full border-2 border-brand-ink px-[9px] text-[13px] font-semibold",
                open === "menu" ? "bg-brand" : "bg-white",
              )}
            >
              {open === "menu" ? (
                <>
                  <X className="h-[18px] w-[18px]" strokeWidth={2.5} aria-hidden="true" />
                  close
                </>
              ) : (
                <>
                  <Menu className="h-[18px] w-[18px]" strokeWidth={2.5} aria-hidden="true" />
                  menu
                  <Count unread={unread} />
                </>
              )}
            </button>
          )}
        </div>
      </nav>

      {open === "menu" && (
        <>
          <div
            id={menuId}
            className={cn(
              "absolute inset-x-0 top-full z-50 mt-[2px] max-h-[calc(100dvh-100%)] overflow-y-auto rounded-b-3xl border-b-2 border-brand-ink bg-white px-2 pb-3 pt-2",
              fits && "lg:hidden",
            )}
          >
            {user ? (
              <>
                {SIGNED_IN_MENU.map((group, i) => (
                  <div key={i}>
                    <ul className="m-0 flex list-none flex-col p-0">{group.map(menuRow)}</ul>
                    <Rule />
                  </div>
                ))}
                {signOutRow}
              </>
            ) : (
              <ul className="m-0 flex list-none flex-col p-0">{[DISCOVER, EXPLORE, signIn].map(menuRow)}</ul>
            )}
          </div>
          <button
            type="button"
            aria-label="close menu"
            tabIndex={-1}
            onClick={() => setOpen(null)}
            className={cn("absolute inset-x-0 top-full z-40 h-[100dvh] bg-[rgba(31,20,32,0.45)]", fits && "lg:hidden")}
          />
        </>
      )}

      {/* Desktop: everything in the bar, "start something" at the far right. */}
      <div
        // Kept in the page while it does not fit, so it can be measured; nobody can see, reach or hear it then.
        inert={!fits}
        aria-hidden={!fits || undefined}
        className={cn("hidden px-[5%] lg:block", fits ? "py-2.5" : "invisible h-0 overflow-hidden")}
      >
        <nav ref={wideBar} aria-label="main" data-bar="wide" className="mx-auto flex max-w-[1120px] items-center gap-x-7">
          <Link href="/" aria-label="tinerary, home" className={cn(WORDMARK, "text-2xl")}>
            tinerary
          </Link>
          <div className="flex flex-none items-center gap-1">
            {isLoading ? (
              <>
                {barLink(DISCOVER)}
                <span aria-hidden="true" className={cn(SKELETON, "ml-1 w-[88px]")} />
                <span aria-hidden="true" className={cn(SKELETON, "ml-1 w-[88px]")} />
              </>
            ) : user ? (
              SIGNED_IN_LINKS.map((item) => barLink(item))
            ) : (
              [DISCOVER, EXPLORE].map((item) => barLink(item))
            )}
          </div>

          <div className="ml-auto flex flex-none items-center gap-2">
            {isLoading ? (
              <>
                <span aria-hidden="true" className={cn(SKELETON, "w-[104px]")} />
                {checking}
              </>
            ) : user ? (
              <>
                <div className="relative flex">
                  <button
                    type="button"
                    aria-expanded={open === "alerts"}
                    aria-controls={alertsId}
                    aria-label={countLabel("alerts", unread)}
                    onClick={() => toggle("alerts")}
                    className={cn(BAR_LINK, open === "alerts" || isCurrent(pathname, ALERTS) ? "bg-brand" : "hover:bg-brand-tint")}
                  >
                    <Icon name="alerts" />
                    alerts
                    <Count unread={unread} />
                  </button>
                  {open === "alerts" && (
                    <div id={alertsId} className={cn(PANEL, "w-[340px]")}>
                      <p className="px-2.5 pb-2 pt-1.5 font-display text-lg font-bold leading-6">alerts</p>
                      {recent.length === 0 ? (
                        <div className="flex flex-col items-center gap-1.5 rounded-[18px] border-[1.5px] border-dashed border-[color:var(--brand-field)] px-5 py-6 text-center">
                          <p className="font-display text-lg font-bold leading-6">{HEADER_COPY.alertsEmptyTitle}</p>
                          <p className="text-sm leading-5 text-brand-muted">{HEADER_COPY.alertsEmptyBody}</p>
                        </div>
                      ) : (
                        <ul className="m-0 flex list-none flex-col p-0">
                          {recent.map((alert) => (
                            <li key={alert.id}>
                              <button
                                type="button"
                                onClick={() => void openAlert(alert)}
                                className="flex min-h-[48px] w-full items-start gap-2.5 rounded-[14px] px-2.5 py-2 text-left hover:bg-brand-tint"
                              >
                                <span
                                  aria-hidden="true"
                                  className={cn("mt-[7px] h-2 w-2 flex-none rounded-full", alert.is_read ? "bg-transparent" : "bg-brand-pink")}
                                />
                                <span className="as-typed min-w-0">
                                  <span className="block text-sm font-semibold leading-5">
                                    {alert.is_read ? "" : <span className="sr-only">new: </span>}
                                    {alertText(alert).title}
                                  </span>
                                  <span className="line-clamp-2 block text-[13px] leading-[18px] text-brand-muted">{alertText(alert).message}</span>
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                      <div className="mt-1 flex items-center justify-between gap-2 px-1">
                        <Link href={ALERTS.href} className="inline-flex min-h-[44px] items-center px-1.5 text-sm font-semibold underline underline-offset-[3px]">
                          {HEADER_COPY.seeAllAlerts}
                        </Link>
                        {unread > 0 && (
                          <button
                            type="button"
                            onClick={() => void markAllAsRead()}
                            className="inline-flex min-h-[44px] items-center px-1.5 text-sm font-semibold underline underline-offset-[3px]"
                          >
                            {HEADER_COPY.markAllRead}
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div className="relative flex">
                  <button
                    type="button"
                    aria-expanded={open === "profile"}
                    aria-controls={profileId}
                    aria-label={`${headerName(name, user.email)}, profile menu`}
                    onClick={() => toggle("profile")}
                    className={cn(
                      "inline-flex h-11 items-center gap-2 rounded-full border-2 border-brand-ink pl-1.5 pr-3 text-[15px] font-semibold",
                      open === "profile" ? "bg-brand" : "bg-white hover:bg-brand-tint",
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className="as-typed flex h-[30px] w-[30px] flex-none items-center justify-center rounded-full bg-brand-ink font-display text-sm font-bold text-white"
                    >
                      {headerName(name, user.email).charAt(0)}
                    </span>
                    <span className="as-typed max-w-[120px] truncate">{headerName(name, user.email)}</span>
                    <ChevronDown className={cn("h-4 w-4 flex-none transition-transform", open === "profile" && "rotate-180")} strokeWidth={2.5} aria-hidden="true" />
                  </button>
                  {open === "profile" && (
                    <div id={profileId} className={cn(PANEL, "w-[240px]")}>
                      <ul className="m-0 flex list-none flex-col p-0">{PROFILE_MENU.map(menuRow)}</ul>
                      <Rule />
                      {signOutRow}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <Link
                href={signIn.href}
                aria-current={isCurrent(pathname, signIn) ? "page" : undefined}
                className={cn(BAR_LINK, "border-2 border-brand-ink bg-white px-4 hover:bg-brand-tint")}
              >
                <Icon name="sign-in" />
                sign in
              </Link>
            )}
            <StartLink className={cn(START, "h-11 flex-none whitespace-nowrap px-[18px] text-[15px]")}>
              <Plus className="h-[18px] w-[18px]" strokeWidth={2.5} aria-hidden="true" />
              start something
            </StartLink>
          </div>
        </nav>
      </div>
    </header>
  )
}
