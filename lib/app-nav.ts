/**
 * The one header: where its links go and the words on it. Pure, so the
 * links and labels can be checked without drawing anything.
 */

import { needsName } from "@/lib/display-name"

export type NavIcon = "home" | "discover" | "explore" | "saved" | "alerts" | "profile" | "settings" | "sign-in"

export interface NavItem {
  key: NavIcon
  label: string
  href: string
  /** Paths this link counts as "the current page" for. */
  match: string[]
}

export const HOME: NavItem = { key: "home", label: "home", href: "/", match: ["/", "/dashboard"] }
export const DISCOVER: NavItem = { key: "discover", label: "discover", href: "/discover", match: ["/discover", "/browse"] }
/** Discover is a feed to scroll; explore is where you look for something specific. */
export const EXPLORE: NavItem = { key: "explore", label: "explore", href: "/explore", match: ["/explore"] }
export const SAVED: NavItem = { key: "saved", label: "saved", href: "/saved", match: ["/saved", "/liked"] }
export const ALERTS: NavItem = { key: "alerts", label: "alerts", href: "/notifications", match: ["/notifications"] }
export const MY_PROFILE: NavItem = { key: "profile", label: "my profile", href: "/profile", match: ["/profile"] }
export const SETTINGS: NavItem = { key: "settings", label: "settings", href: "/settings", match: ["/settings"] }

/** Signed in, in the order the menu lists them. A rule sits between the groups. */
export const SIGNED_IN_MENU: NavItem[][] = [[HOME, DISCOVER, EXPLORE, SAVED, ALERTS], [MY_PROFILE, SETTINGS]]
/** The links beside the logo on desktop. */
export const SIGNED_IN_LINKS: NavItem[] = [HOME, DISCOVER, EXPLORE, SAVED]
export const PROFILE_MENU: NavItem[] = [MY_PROFILE, SETTINGS]

export function isCurrent(pathname: string, item: NavItem, viewerId?: string | null): boolean {
  if (item.key === "profile" && viewerId && pathname === `/user/${viewerId}`) return true
  return item.match.some((prefix) => (prefix === "/" ? pathname === "/" : pathname === prefix || pathname.startsWith(`${prefix}/`)))
}

/** Sign in, then come back to the page they were on. */
export function signInItem(pathname: string): NavItem {
  const back = pathname && pathname !== "/" && !pathname.startsWith("/auth") ? `?redirectTo=${encodeURIComponent(pathname)}` : ""
  return { key: "sign-in", label: "sign in", href: `/auth${back}`, match: ["/auth"] }
}

/** The number in the badge: "3", "99+", or "" when there is nothing new. */
export function countText(unread: number): string {
  if (!Number.isFinite(unread) || unread <= 0) return ""
  return unread > 99 ? "99+" : String(Math.floor(unread))
}

/** What a screen reader hears for a control that carries the count. */
export function countLabel(label: string, unread: number): string {
  const n = countText(unread)
  if (!n) return label
  return `${label}, ${n} new ${label === "alerts" ? "" : unread === 1 ? "alert" : "alerts"}`.trim()
}

/** The first name, as typed, on the profile button; "me" when there is none. */
export function headerName(name: string | null | undefined, email?: string | null): string {
  // Never made from the email address: a name with an "@" in it, or the
  // email's handle, is not a name the person gave.
  if (needsName(name, email)) return "me"
  return (name ?? "").trim().split(/\s+/)[0] || "me"
}

export const HEADER_COPY = {
  checking: "checking if you’re signed in…",
  alertsEmptyTitle: "nothing new",
  alertsEmptyBody: "when friends answer or steal one of your trips or events, it shows up here.",
  seeAllAlerts: "see all alerts",
  markAllRead: "mark all read",
} as const
