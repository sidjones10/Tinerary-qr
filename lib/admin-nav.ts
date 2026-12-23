/**
 * The admin menu: every admin page, grouped under a few plain headings.
 * Pure, so the list can be checked against the pages on disk without
 * drawing anything (story 82).
 */

export type AdminIcon =
  | "dashboard"
  | "growth"
  | "weekly-report"
  | "analytics"
  | "users"
  | "waitlist"
  | "user-reports"
  | "tickets"
  | "businesses"
  | "referrals"
  | "trips"
  | "reports"
  | "moderation"
  | "reviews"
  | "site-copy"
  | "homepage"
  | "polls"
  | "email"
  | "email-preview"
  | "notifications"
  | "audit-log"
  | "errors"
  | "system-health"
  | "cron-jobs"
  | "webhooks"
  | "all-pages"
  | "settings"

export interface AdminNavItem {
  key: AdminIcon
  label: string
  href: string
}

export interface AdminNavGroup {
  heading: string
  items: AdminNavItem[]
}

export const ADMIN_HOME = "/admin"

export const ADMIN_NAV: AdminNavGroup[] = [
  {
    heading: "overview",
    items: [
      { key: "dashboard", label: "dashboard", href: "/admin" },
      { key: "weekly-report", label: "weekly report", href: "/admin/weekly-report" },
      { key: "growth", label: "growth", href: "/admin/growth" },
      { key: "analytics", label: "analytics", href: "/admin/analytics" },
    ],
  },
  {
    heading: "people",
    items: [
      { key: "users", label: "users", href: "/admin/users" },
      { key: "waitlist", label: "beta waitlist", href: "/admin/waitlist" },
      { key: "user-reports", label: "reported people", href: "/admin/user-reports" },
      { key: "tickets", label: "support tickets", href: "/admin/tickets" },
      { key: "businesses", label: "businesses and creators", href: "/admin/businesses" },
      { key: "referrals", label: "referrals", href: "/admin/referrals" },
    ],
  },
  {
    heading: "trips and content",
    items: [
      { key: "trips", label: "trips and events", href: "/admin/itineraries" },
      { key: "reports", label: "reported content", href: "/admin/reports" },
      { key: "moderation", label: "moderation", href: "/admin/moderation" },
      { key: "reviews", label: "reviews and comments", href: "/admin/reviews" },
      { key: "homepage", label: "featured on homepage", href: "/admin/homepage" },
      { key: "site-copy", label: "site copy", href: "/admin/content" },
      { key: "polls", label: "polls", href: "/admin/polls" },
    ],
  },
  {
    heading: "email and alerts",
    items: [
      { key: "email", label: "email and bulk send", href: "/admin/communications" },
      { key: "email-preview", label: "email previews", href: "/admin/email-preview" },
      { key: "notifications", label: "alerts and push", href: "/admin/notifications-health" },
    ],
  },
  {
    heading: "system",
    items: [
      { key: "audit-log", label: "audit log", href: "/admin/audit-log" },
      { key: "errors", label: "errors", href: "/admin/errors" },
      { key: "system-health", label: "system health", href: "/admin/system-health" },
      { key: "cron-jobs", label: "scheduled jobs", href: "/admin/cron-jobs" },
      { key: "webhooks", label: "webhooks", href: "/admin/webhooks" },
      { key: "all-pages", label: "every site page", href: "/admin/pages" },
      { key: "settings", label: "site settings", href: "/admin/settings" },
    ],
  },
]

export const ADMIN_PAGES: AdminNavItem[] = ADMIN_NAV.flatMap((group) => group.items)

/** Words on the bar every admin page shows. */
export const ADMIN_COPY = {
  area: "admin area",
  backToSite: "back to the site",
  backToSiteHref: "/",
  openMenu: "open admin menu",
  menuTitle: "admin menu",
  signOut: "sign out",
} as const

/** The menu item the person is on: an exact match, or the page a sub-page sits under. */
export function currentAdminItem(pathname: string | null | undefined): AdminNavItem | undefined {
  if (!pathname) return undefined
  const path = pathname.replace(/\/+$/, "") || "/"
  let best: AdminNavItem | undefined
  for (const item of ADMIN_PAGES) {
    const hit = item.href === ADMIN_HOME ? path === ADMIN_HOME : path === item.href || path.startsWith(`${item.href}/`)
    if (hit && (!best || item.href.length > best.href.length)) best = item
  }
  return best
}

export function isCurrentAdminItem(pathname: string | null | undefined, item: AdminNavItem): boolean {
  return currentAdminItem(pathname)?.href === item.href
}
