"use client"

import { Suspense, useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { Button } from "@/components/ui/button"
import { CountingSwitch, useIncludeExcluded } from "@/components/admin/admin-numbers"
import { DiscoverViewsTable, WeeklyReportTable, useWeeklyReport } from "@/components/admin/weekly-report"
import { REPORT_TIME_ZONE } from "@/lib/admin-metrics"

interface ExcludedAccount {
  user_id: string
  name: string | null
  username: string | null
  reason: "test" | "staff"
}

/**
 * Story 80: the Monday report. Last week beside the week before, with the
 * same figures the dashboard shows for any period.
 */
export default function WeeklyReportPage() {
  return (
    <Suspense>
      <WeeklyReport />
    </Suspense>
  )
}

function WeeklyReport() {
  const [includeExcluded, setIncludeExcluded] = useIncludeExcluded()
  const { weeks, error } = useWeeklyReport(2, includeExcluded)
  const [excluded, setExcluded] = useState<ExcludedAccount[] | null>(null)
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    createClient()
      .rpc("admin_excluded_accounts")
      .then(({ data }) => setExcluded((data as ExcludedAccount[]) ?? []))
  }, [refresh])

  return (
    <div className="mx-auto max-w-5xl p-4 lg:p-8">
      <div className="mb-6 flex items-center gap-3">
        <Button variant="ghost" size="icon" asChild aria-label="back to the dashboard">
          <Link href={`/admin${includeExcluded ? "?include=all" : ""}`}>
            <ArrowLeft className="h-5 w-5" />
          </Link>
        </Button>
        <div>
          <h1 className="text-2xl font-bold text-[#2c2420] dark:text-foreground">weekly report</h1>
          <p className="text-sm text-[#2c2420]/60 dark:text-foreground/60">
            monday to sunday, central time ({REPORT_TIME_ZONE.toLowerCase()}). the dashboard uses the same definitions.
          </p>
        </div>
      </div>

      <div className="mb-6">
        <CountingSwitch include={includeExcluded} onChange={setIncludeExcluded} excludedCount={excluded?.length} />
      </div>

      {error && (
        <p role="alert" className="mb-4 text-sm text-red-700">
          {error}
        </p>
      )}
      {!weeks && !error && (
        <p role="status" className="py-10 text-center text-sm text-[#2c2420]/60">
          loading…
        </p>
      )}
      {weeks && <WeeklyReportTable weeks={weeks} />}
      {weeks && <DiscoverViewsTable weeks={weeks} />}

      <ExcludedAccounts accounts={excluded} onChanged={() => setRefresh((n) => n + 1)} />
    </div>
  )
}

function ExcludedAccounts({ accounts, onChanged }: { accounts: ExcludedAccount[] | null; onChanged: () => void }) {
  const [username, setUsername] = useState("")
  const [message, setMessage] = useState("")
  const [busy, setBusy] = useState(false)

  const setTest = useCallback(
    async (userId: string, isTest: boolean, who: string) => {
      setBusy(true)
      setMessage("")
      const { error } = await createClient().rpc("admin_set_test_account", { p_user: userId, p_is_test: isTest })
      setBusy(false)
      if (error) {
        setMessage("that didn't save. try again.")
        return
      }
      setMessage(isTest ? `${who} is now a test account and left out of the numbers.` : `${who} is counted again.`)
      onChanged()
    },
    [onChanged],
  )

  const markByUsername = async (e: React.FormEvent) => {
    e.preventDefault()
    const handle = username.trim().replace(/^@/, "")
    if (!handle) return
    const { data } = await createClient().from("profiles").select("id, username").ilike("username", handle).maybeSingle()
    if (!data) {
      setMessage(`no account with the handle @${handle}.`)
      return
    }
    await setTest(data.id, true, `@${data.username}`)
    setUsername("")
  }

  return (
    <section aria-labelledby="left-out" className="mt-10">
      <h2 id="left-out" className="text-lg font-semibold text-[#2c2420] dark:text-foreground">
        left out of the numbers
      </h2>
      <p className="mt-1 text-sm text-[#2c2420]/60 dark:text-foreground/60">
        staff are admins. test accounts are the qa addresses and any account marked here. marking is written to the audit log.
      </p>
      {accounts === null ? (
        <p className="mt-3 text-sm text-[#2c2420]/60">loading…</p>
      ) : accounts.length === 0 ? (
        <p className="mt-3 text-sm text-[#2c2420]/60">nobody is left out.</p>
      ) : (
        <ul className="mt-3 divide-y divide-[#2c2420]/10 rounded-2xl border border-[#2c2420]/10 bg-white/70 dark:bg-card/70">
          {accounts.map((a) => {
            const who = a.username ? `@${a.username}` : a.name || "someone"
            return (
              <li key={a.user_id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                <span className="min-w-0 break-words text-sm">
                  <span className="as-typed">{who}</span>
                  <span className="ml-2 text-xs text-[#2c2420]/60">{a.reason}</span>
                </span>
                {a.reason === "test" && (
                  <Button variant="outline" size="sm" className="min-h-[44px]" disabled={busy} onClick={() => setTest(a.user_id, false, who)}>
                    count again
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      )}
      <form onSubmit={markByUsername} className="mt-4 flex flex-wrap items-end gap-2">
        <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm font-medium">
          mark a test account by handle
          <input
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="@handle"
            className="min-h-[44px] rounded-lg border border-[#2c2420]/20 bg-white px-3 text-base dark:bg-card"
          />
        </label>
        <Button type="submit" className="min-h-[44px]" disabled={busy || !username.trim()}>
          mark as test
        </Button>
      </form>
      {message && (
        <p role="status" className="mt-2 text-sm">
          {message}
        </p>
      )}
    </section>
  )
}
