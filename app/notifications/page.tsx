"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowLeft, Check } from "lucide-react"
import { AppHeader } from "@/components/app-header"
import { useAuth } from "@/providers/auth-provider"
import { useNotifications } from "@/hooks/use-notifications"
import { ALERT_FILTERS, type AlertFilter, alertTimeAgo, displayAlertText, matchesFilter } from "@/lib/alerts"
import { cn } from "@/lib/utils"

const FOCUS =
  "focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-brand-ink"
const CHIP = `inline-flex min-h-[44px] items-center rounded-full border-2 border-brand-ink px-4 font-display text-sm font-bold ${FOCUS}`
const PILL = `inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border-2 border-brand-ink bg-white px-4 font-display text-sm font-bold text-brand-ink hover:bg-brand-tint disabled:border-[color:var(--brand-disabled)] disabled:bg-[color:var(--brand-disabled)] disabled:text-brand-muted ${FOCUS}`

const EMPTY: Record<AlertFilter, { title: string; body: string }> = {
  all: { title: "nothing new", body: "when friends answer or steal one of your trips or events, it shows up here." },
  invites: { title: "no invites", body: "when someone invites you to a trip or an event, it shows up here." },
  activity: { title: "no activity yet", body: "answers, comments and steals on your trips and events show up here." },
}

/**
 * /notifications: every alert, newest first, with three filter chips.
 * "all" includes reminders; "invites" and "activity" never do.
 */
export default function NotificationsPage() {
  const router = useRouter()
  const { user, loading: authLoading } = useAuth()
  const [filter, setFilter] = useState<AlertFilter>("all")
  const { notifications, loading, error, markAsRead, markAllAsRead } = useNotifications(user?.id)

  // Alerts are personal: logged out, go and sign in.
  useEffect(() => {
    if (!authLoading && !user) router.replace("/auth?redirectTo=/notifications")
  }, [authLoading, user, router])

  const shown = notifications.filter((alert) => matchesFilter(alert, filter))
  const unread = notifications.filter((alert) => !alert.is_read).length
  const busy = authLoading || (loading && notifications.length === 0)

  const open = async (alert: { id: string; is_read: boolean; link_url?: string | null }) => {
    if (!alert.is_read) await markAsRead(alert.id)
    if (alert.link_url) router.push(alert.link_url)
  }

  return (
    <div className="brand-page flex min-h-screen flex-col lowercase">
      <AppHeader />

      <main className="mx-auto w-full max-w-[640px] flex-1 px-4 py-6 md:py-10">
        <Link
          href="/"
          className={cn("inline-flex min-h-[44px] items-center text-sm font-semibold text-brand-ink underline-offset-4 hover:underline", FOCUS)}
        >
          <ArrowLeft className="mr-2 h-4 w-4" aria-hidden="true" />
          back
        </Link>

        <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
          <h1 className="brand-heading brand-text-title">alerts</h1>
          <button type="button" className={PILL} onClick={() => void markAllAsRead()} disabled={unread === 0}>
            <Check className="h-4 w-4" aria-hidden="true" />
            mark all as read
          </button>
        </div>
        <p className="mt-1 text-sm text-brand-muted" role="status">
          {unread === 0 ? "you're all caught up." : `${unread} unread`}
        </p>

        <div role="group" aria-label="show" className="mt-5 flex flex-wrap gap-2">
          {ALERT_FILTERS.map((option) => (
            <button
              key={option.key}
              type="button"
              aria-pressed={filter === option.key}
              onClick={() => setFilter(option.key)}
              className={cn(CHIP, filter === option.key ? "bg-brand text-brand-ink" : "bg-white text-brand-ink hover:bg-brand-tint")}
            >
              {option.label}
            </button>
          ))}
        </div>

        <section aria-label={`${filter} alerts`} className="mt-5">
          {busy ? (
            <p role="status" className="py-12 text-center text-brand-muted">
              loading alerts…
            </p>
          ) : error ? (
            <p role="alert" className="py-12 text-center text-brand-muted">
              alerts didn’t load. refresh to try again.
            </p>
          ) : shown.length === 0 ? (
            <div className="rounded-[18px] border-[1.5px] border-dashed border-[color:var(--brand-field)] px-5 py-10 text-center">
              <h2 className="brand-heading brand-text-subheading">{EMPTY[filter].title}</h2>
              <p className="mt-1 text-sm text-brand-muted">{EMPTY[filter].body}</p>
            </div>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-3 p-0">
              {shown.map((alert) => {
                const title = displayAlertText(alert.title, "title")
                const message = displayAlertText(alert.message)
                return (
                  <li key={alert.id} className={cn("brand-card-flat flex flex-col gap-2 p-4", !alert.is_read && "bg-brand-tint")}>
                    <div className="flex items-start gap-2.5">
                      <span
                        aria-hidden="true"
                        className={cn("mt-[7px] h-2.5 w-2.5 flex-none rounded-full", alert.is_read ? "bg-transparent" : "bg-brand-pink")}
                      />
                      <div className="min-w-0 flex-1">
                        <h2 className="as-typed break-words text-base font-semibold leading-6">
                          {!alert.is_read && <span className="sr-only">new: </span>}
                          {title}
                        </h2>
                        {message && <p className="as-typed break-words text-sm leading-5 text-brand-muted">{message}</p>}
                        <p className="mt-1 text-[13px] leading-[18px] text-brand-muted">{alertTimeAgo(alert.created_at)}</p>
                      </div>
                    </div>
                    {(alert.link_url || !alert.is_read) && (
                      <div className="flex flex-wrap gap-2 pl-5">
                        {alert.link_url && (
                          <button type="button" className={PILL} onClick={() => void open(alert)}>
                            open
                          </button>
                        )}
                        {!alert.is_read && (
                          <button type="button" className={PILL} onClick={() => void markAsRead(alert.id)}>
                            <Check className="h-4 w-4" aria-hidden="true" />
                            mark as read
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      </main>
    </div>
  )
}
