/**
 * Story 80: every number the admin pages show is defined here, once.
 *
 * The counting itself happens in Supabase (admin_metrics() in migration
 * 119), so the dashboard, the weekly report, the growth page and analytics
 * all read the same figures. This file holds the names, the plain-words
 * definitions shown beside each number, and the small pure helpers the pages
 * share. Test and staff accounts are left out of every count unless the
 * admin turns on "count test and staff accounts".
 */

export const REPORT_TIME_ZONE = "America/Chicago"

export type MetricKey =
  | "signups"
  | "people_made_plan"
  | "links_shared"
  | "shared_link_opens"
  | "guest_answers"
  | "guest_answers_adopted"
  | "steals"
  | "steal_taps"
  | "steal_screens_finished"
  | "group_chat_home"
  | "group_chat_plan_page"
  | "plans_with_cohost"
  | "cohost_stops"
  | "opens_homepage"
  | "opens_discover"
  | "opens_plan"
  | "opens_my_plans"
  | "suggestions_shown"
  | "suggestions_added"
  | "plans_with_suggestion"
  | "public_plans_added"
  | "people_total"
  | "plans_total"
  | "public_plans_total"
  | DiscoverViewKey

export interface MetricDefinition {
  key: MetricKey
  label: string
  help: string
}

/**
 * Story 101: discover's two views, "standard" and "full" (full screen),
 * counted side by side (they replace story 68b's plans and photos). Counted
 * in admin_metrics() from discover_events (migration 134). A visit is one
 * device's time on discover, ended by half an hour away. Review after 60 days.
 */
type DiscoverViewKey =
  | "discover_visits_standard"
  | "discover_visits_full"
  | "discover_seen_standard"
  | "discover_seen_full"
  | "discover_opened_standard"
  | "discover_opened_full"
  | "discover_saved_standard"
  | "discover_saved_full"
  | "discover_stolen_standard"
  | "discover_stolen_full"
  | "discover_visits"
  | "discover_visits_entered_full"
  | "discover_place_by_swipe"
  | "discover_place_by_key"
  | "discover_place_by_button"
  | "discover_place_by_place_name"
  | "discover_place_by_chip"
  | "discover_opened_by_swipe"

export interface DiscoverViewRow {
  label: string
  help: string
  standard: DiscoverViewKey
  full: DiscoverViewKey
  /** Also shown divided by that view's visits. */
  perVisit: boolean
}

export const DISCOVER_VIEW_ROWS: DiscoverViewRow[] = [
  {
    label: "visits",
    help: "visits where at least one plan was on screen in this view. one visit can count in both.",
    standard: "discover_visits_standard",
    full: "discover_visits_full",
    perVisit: false,
  },
  {
    label: "plans seen",
    help: "a plan on screen on discover. one per device per plan per view per half hour.",
    standard: "discover_seen_standard",
    full: "discover_seen_full",
    perVisit: true,
  },
  {
    label: "opens",
    help: "taps on open from a discover plan.",
    standard: "discover_opened_standard",
    full: "discover_opened_full",
    perVisit: false,
  },
  {
    label: "saves",
    help: "taps on save from a discover plan (un-saves aren't counted).",
    standard: "discover_saved_standard",
    full: "discover_saved_full",
    perVisit: true,
  },
  {
    label: "steals",
    help: "steals started from a discover plan and finished. the steals row above counts finished copies from anywhere.",
    standard: "discover_stolen_standard",
    full: "discover_stolen_full",
    perVisit: true,
  },
]

export const DISCOVER_FULL_METRICS: MetricDefinition[] = [
  {
    key: "discover_visits",
    label: "discover visits",
    help: "visits to discover, signed in or not. a visit ends after half an hour away.",
  },
  {
    key: "discover_visits_entered_full",
    label: "visits that entered full screen",
    help: "visits where the person opened full screen, or arrived in it from a link or their last choice.",
  },
]

/** Story 107 (migration 136): how people get into a plan's place on discover, and plans opened by the last swipe. */
export const DISCOVER_PLACE_METRICS: MetricDefinition[] = [
  {
    key: "discover_place_by_swipe",
    label: "place mode entered by swipe",
    help: "a swipe left on a plan, in either view.",
  },
  {
    key: "discover_place_by_button",
    label: "place mode entered by button",
    help: "taps on \"more [place] plans\" or \"into this plan’s place\".",
  },
  {
    key: "discover_place_by_place_name",
    label: "place mode entered by place name",
    help: "taps on the place name in full screen.",
  },
  {
    key: "discover_place_by_chip",
    label: "place mode entered by chip",
    help: "taps on a place chip that opens place mode. none do yet: the chip in place mode only leaves.",
  },
  {
    key: "discover_place_by_key",
    label: "place mode entered by → key",
    help: "the → key on a computer.",
  },
  {
    key: "discover_opened_by_swipe",
    label: "plans opened by the last swipe",
    help: "plan pages opened by swiping left past the place (or past the plan card when its place has no other plans).",
  },
]

/** "2.4", or "–" with no visits. */
export function perVisit(count: number, visits: number): string {
  if (!(visits > 0)) return "–"
  return (Math.round((count / visits) * 10) / 10).toString()
}

/** Story 119: steals started on discover and finished, per discover visit. Two decimals, because it starts near zero. */
export function stealsPerVisit(v: Pick<Record<MetricKey, number>, "discover_stolen_standard" | "discover_stolen_full" | "discover_visits">): string {
  if (!(v.discover_visits > 0)) return "–"
  return (Math.round(((v.discover_stolen_standard + v.discover_stolen_full) / v.discover_visits) * 100) / 100).toString()
}

const DISCOVER_VIEW_METRICS: MetricDefinition[] = [
  ...DISCOVER_VIEW_ROWS.flatMap((row) => [
    { key: row.standard, label: `${row.label}, standard`, help: row.help },
    { key: row.full, label: `${row.label}, full screen`, help: row.help },
  ]),
  ...DISCOVER_FULL_METRICS,
  ...DISCOVER_PLACE_METRICS,
]

/** The weekly report's rows, in order. Discover's per-view figures are in DISCOVER_VIEW_ROWS. */
export const WEEKLY_METRICS: MetricDefinition[] = [
  {
    key: "signups",
    label: "signups",
    help: "accounts created in the period.",
  },
  {
    key: "people_made_plan",
    label: "people who made a trip or event",
    help: "people who started at least one trip or event in the period. stolen copies don't count here; they count as steals.",
  },
  {
    key: "links_shared",
    label: "links copied or shared",
    help: "taps on copy link, share, add people or send to the group chat (with a plan), by anyone, signed in or not.",
  },
  {
    key: "shared_link_opens",
    label: "shared links opened by someone logged out",
    help: "a logged-out visitor opening a plan from its shared link (its share link, or an invite link). one per device per plan per half hour. opens recorded before 11 dec 2026 weren't marked shared or not, so they are counted.",
  },
  {
    key: "guest_answers",
    label: "guest answers",
    help: "first answers (i'm in, maybe, can't) from guests without an account. changing an answer isn't a new one.",
  },
  {
    key: "guest_answers_adopted",
    label: "guest answers moved to an account",
    help: "answers given with just a first name whose person then signed up or signed in on the same device. counted since story 120, one per plan. someone who signs up on another device isn't seen.",
  },
  {
    key: "steals",
    label: "steals",
    help: "copies made with steal this trip or steal this event.",
  },
  {
    key: "steal_taps",
    label: "tapped steal, signed out",
    help: "someone signed out opening the steal screen. one per device per plan per half hour. counted since story 94.",
  },
  {
    key: "steal_screens_finished",
    label: "finished the steal screen",
    help: "signed out, typed an email and a date of birth, and got the email. counted since story 94.",
  },
  {
    key: "group_chat_home",
    label: "send to the group chat, from home",
    help: "taps on the button on home, with a plan or without. counted since story 114.",
  },
  {
    key: "group_chat_plan_page",
    label: "send to the group chat, from a plan",
    help: "taps on the button on a plan's page, by its owner or anyone on it. also counted in links copied or shared.",
  },
  {
    key: "plans_with_cohost",
    label: "plans with a co-host",
    help: "plans with at least one co-host by the end of the period. a plan whose co-hosts were all removed since isn't counted.",
  },
  {
    key: "cohost_stops",
    label: "stops added by co-hosts",
    help: "stops added in the period by a co-host and still on their plan. counted since story 118.",
  },
  {
    key: "opens_homepage",
    label: "opens on the homepage",
    help: "signed out, someone opening tinerary. one per device per half hour. counted since story 119.",
  },
  {
    key: "opens_discover",
    label: "opens on discover",
    help: "signed in, the app opening in full-screen discover: nothing coming up, or they chose it in settings. one per person per half hour.",
  },
  {
    key: "opens_plan",
    label: "opens on a plan",
    help: "signed in, the app opening on their next plan. one per person per half hour.",
  },
  {
    key: "opens_my_plans",
    label: "opens on my plans",
    help: "signed in, the app opening on home: they chose it, or a plan was waiting for them to confirm. one per person per half hour.",
  },
  {
    key: "suggestions_shown",
    label: "suggested stops shown",
    help: "someone editing a plan saw stops from other people's plans. one per person or device per half hour. counted since story 116.",
  },
  {
    key: "suggestions_added",
    label: "suggested stops added",
    help: "taps on add beside a suggested stop, whether or not the plan was saved after.",
  },
  {
    key: "plans_with_suggestion",
    label: "plans saved with a suggested stop",
    help: "plans saved in the period with at least one suggested stop still in them.",
  },
  {
    key: "public_plans_added",
    label: "public plans added",
    help: "trips and events started in the period that are public and listed on discover now.",
  },
]

export const TOTAL_METRICS: MetricDefinition[] = [
  { key: "people_total", label: "people", help: "every account." },
  {
    key: "plans_total",
    label: "trips and events",
    help: "every trip and event, private and public, including stolen copies.",
  },
  {
    key: "public_plans_total",
    label: "public plans",
    help: "public and listed on discover. this is what a person's profile shows to everyone else.",
  },
]

export const EXCLUDED_HELP =
  "test accounts (qa addresses, or marked test) and staff (admins) are left out unless you turn this on. for plans, opens and guest answers on a test account's plan are left out too."

const ALL = [...WEEKLY_METRICS, ...TOTAL_METRICS, ...DISCOVER_VIEW_METRICS]

export function metricDefinition(key: MetricKey): MetricDefinition {
  const found = ALL.find((m) => m.key === key)
  if (!found) throw new Error(`unknown metric ${key}`)
  return found
}

export interface MetricRow {
  metric: string
  value: number | string
}

/** admin_metrics() rows as a map, with every known metric present (0 when missing). */
export function metricMap(rows: MetricRow[] | null | undefined): Record<MetricKey, number> {
  const out = Object.fromEntries(ALL.map((m) => [m.key, 0])) as Record<MetricKey, number>
  for (const row of rows ?? []) {
    if (row.metric in out) out[row.metric as MetricKey] = Number(row.value) || 0
  }
  return out
}

export interface WeeklyMetricRow extends MetricRow {
  week_start: string
}

export interface WeekColumn {
  weekStart: string
  values: Record<MetricKey, number>
}

/** admin_weekly_report() rows as one column per week, newest first. */
export function weekColumns(rows: WeeklyMetricRow[] | null | undefined): WeekColumn[] {
  const byWeek = new Map<string, MetricRow[]>()
  for (const row of rows ?? []) {
    const list = byWeek.get(row.week_start) ?? []
    list.push(row)
    byWeek.set(row.week_start, list)
  }
  return [...byWeek.entries()]
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .map(([weekStart, list]) => ({ weekStart, values: metricMap(list) }))
}

/** "mon dec 1 – sun dec 7" for a week starting on the given date (yyyy-mm-dd). */
export function weekLabel(weekStart: string): string {
  const [y, m, d] = weekStart.split("-").map(Number)
  const start = new Date(Date.UTC(y, m - 1, d))
  const end = new Date(Date.UTC(y, m - 1, d + 6))
  const fmt = (date: Date) =>
    date.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).toLowerCase().replace(",", "")
  return `${fmt(start)} – ${fmt(end)}`
}

/** The change from last week, in words: "+3", "−2", "same". */
export function changeText(now: number, before: number): string {
  const diff = now - before
  if (diff === 0) return "same"
  return diff > 0 ? `+${diff}` : `−${Math.abs(diff)}`
}

/** The admin date filter: how many days back each choice reaches. */
export const RANGE_DAYS = { "7d": 7, "30d": 30, "90d": 90 } as const
export type RangeKey = keyof typeof RANGE_DAYS

/** The period a filter covers and the same length just before it. */
export function rangeWindow(range: RangeKey, now: Date = new Date()) {
  const days = RANGE_DAYS[range] ?? 30
  const ms = days * 24 * 60 * 60 * 1000
  const to = new Date(now.getTime())
  const from = new Date(to.getTime() - ms)
  const previousFrom = new Date(from.getTime() - ms)
  return { from, to, previousFrom, previousTo: from }
}

/** Percent change, or null when there is nothing to compare with. */
export function trendPercent(now: number, before: number): number | null {
  if (before <= 0) return null
  return Math.round(((now - before) / before) * 100)
}

/**
 * itinerary_metrics has one row per plan (UNIQUE itinerary_id), so Supabase
 * embeds it as an object, not a list. Reading `[0]` of an object is why the
 * trips page showed all zeros. Accept both shapes.
 */
export interface PlanMetrics {
  view_count: number
  like_count: number
  save_count: number
  share_count: number
}

export function planMetrics(embedded: unknown): PlanMetrics {
  const row = (Array.isArray(embedded) ? embedded[0] : embedded) as Partial<PlanMetrics> | null | undefined
  return {
    view_count: Number(row?.view_count) || 0,
    like_count: Number(row?.like_count) || 0,
    save_count: Number(row?.save_count) || 0,
    share_count: Number(row?.share_count) || 0,
  }
}

// ---------------------------------------------------------------------------
// Email
// ---------------------------------------------------------------------------

export interface EmailLogRow {
  id?: string
  email_type: string
  status: string | null
  user_id?: string | null
  recipient_email?: string | null
  error_message?: string | null
  delivered_at?: string | null
  opened_at?: string | null
  clicked_at?: string | null
  bounced_at?: string | null
  complained_at?: string | null
  created_at?: string | null
}

export interface EmailCounts {
  sent: number
  delivered: number
  noReport: number
  opened: number
  clicked: number
  bounced: number
  complained: number
  failed: number
  suppressed: number
}

export const EMAIL_HELP: Record<keyof EmailCounts, string> = {
  sent: "handed to resend.",
  delivered: "resend reported the receiving server accepted it.",
  noReport: "sent, but resend never reported back (no delivery, bounce or complaint).",
  opened: "opened at least once. only recorded when open tracking is on in resend.",
  clicked: "a link in it was clicked at least once. only recorded when click tracking is on in resend.",
  bounced: "the receiving server refused it for good, or gave up.",
  complained: "the recipient marked it as spam.",
  failed: "resend refused to send it at all.",
  suppressed: "not handed to resend: the address is on the suppression list (it bounced for good, bounced 3 times, or marked us as spam).",
}

/**
 * Counted from the timestamps the webhook sets, never from `status`: a later
 * webhook used to overwrite the status (a "delayed" report replaced
 * "bounced"), and "opened" never changed it at all.
 */
export function emailCounts(rows: EmailLogRow[]): EmailCounts {
  const c: EmailCounts = { sent: 0, delivered: 0, noReport: 0, opened: 0, clicked: 0, bounced: 0, complained: 0, failed: 0, suppressed: 0 }
  for (const row of rows) {
    if (row.status === "failed") {
      c.failed++
      continue
    }
    // Story 50: never handed to resend, so not "sent".
    if (row.status === "suppressed") {
      c.suppressed++
      continue
    }
    c.sent++
    const bounced = !!row.bounced_at || row.status === "bounced"
    const complained = !!row.complained_at || row.status === "complained"
    const delivered = !bounced && (!!row.delivered_at || row.status === "delivered" || !!row.opened_at || !!row.clicked_at)
    if (bounced) c.bounced++
    if (complained) c.complained++
    if (delivered) c.delivered++
    if (row.opened_at) c.opened++
    if (row.clicked_at) c.clicked++
    if (!bounced && !complained && !delivered) c.noReport++
  }
  return c
}

export function emailCountsByType(rows: EmailLogRow[]): { type: string; counts: EmailCounts }[] {
  const byType = new Map<string, EmailLogRow[]>()
  for (const row of rows) {
    const list = byType.get(row.email_type) ?? []
    list.push(row)
    byType.set(row.email_type, list)
  }
  return [...byType.entries()]
    .map(([type, list]) => ({ type, counts: emailCounts(list) }))
    .sort(
      (a, b) =>
        b.counts.sent + b.counts.failed + b.counts.suppressed - (a.counts.sent + a.counts.failed + a.counts.suppressed),
    )
}

/** A share of sent, as "12%", or "–" when nothing was sent. */
export function rateText(part: number, whole: number): string {
  if (whole <= 0) return "–"
  return `${Math.round((part / whole) * 1000) / 10}%`
}

/** "signin_alert" → "signin alert". */
export function emailTypeLabel(type: string): string {
  return type.replace(/_/g, " ")
}

/**
 * A bounce in plain words, from the provider payload the webhook stored.
 * The payload itself is never shown.
 */
export function bounceReason(errorMessage: string | null | undefined): string {
  if (!errorMessage) return "the receiving server refused it"
  let bounce: { type?: string; subType?: string; diagnosticCode?: unknown } | undefined
  try {
    const parsed = JSON.parse(errorMessage)
    bounce = parsed?.bounce ?? parsed
  } catch {
    bounce = undefined
  }
  const diagnostic = JSON.stringify(bounce?.diagnosticCode ?? errorMessage).toLowerCase()
  const type = (bounce?.type ?? "").toLowerCase()
  const sub = (bounce?.subType ?? "").toLowerCase()

  if (/lookup dns|domain not found|no such domain|nxdomain|host not found/.test(diagnostic)) return "the email domain doesn't exist"
  if (sub === "suppressed" || sub === "onaccountsuppressionlist") return "resend won't send here: it bounced or was marked spam before"
  if (sub === "mailboxfull" || /mailbox full|over quota/.test(diagnostic)) return "the mailbox is full"
  if (sub === "messagetoolarge") return "the email was too large"
  if (sub === "contentrejected") return "the receiving server rejected the content"
  if (/user unknown|no such user|does not exist|unknown recipient|recipient address rejected/.test(diagnostic) || sub === "noemail")
    return "the address doesn't exist"
  if (type === "permanent") return "the address doesn't accept email"
  if (/expired|unable to deliver in/.test(diagnostic)) return "the receiving server didn't accept it in time"
  if (type === "transient") return "the mailbox was unavailable for a while"
  return "the receiving server refused it"
}
