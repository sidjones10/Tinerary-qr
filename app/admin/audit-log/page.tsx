"use client"

import { useState, useEffect, useCallback } from "react"
import Link from "next/link"
import { ArrowLeft, Loader2, RefreshCw, Shield, LogIn } from "lucide-react"
import { Button } from "@/components/ui/button"

/**
 * Story 79: every admin action, newest first, filtered by person and action.
 * Entries are read-only: this page has no way to edit or remove one.
 */

type Person = { id: string; name: string | null; username: string | null }

interface AuditEntry {
  id: string
  actor_id: string
  action: string
  label: string
  target_id: string | null
  metadata: Record<string, any> | null
  created_at: string
  actor: Person
}

interface AuditData {
  logs: AuditEntry[]
  loginEvents: Array<{ id: string; user_id: string; ip_address: string | null; user_agent: string | null; created_at: string; revoked: boolean | null; person: Person | null }>
  people: Person[]
  actions: Array<{ action: string; label: string }>
  total: number
  page: number
  totalPages: number
}

const DANGER = new Set(["user_deleted", "delete_user", "trip_deleted", "user_reset", "admin_granted", "admin_removed", "bulk_email_send"])

function personName(p: Person | null | undefined): string {
  if (!p) return "someone"
  return p.name || (p.username ? `@${p.username}` : "someone")
}

function exactTime(d: string): string {
  return new Date(d).toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).toLowerCase()
}

function show(v: unknown): string {
  if (v === null || v === undefined || v === "") return "empty"
  if (typeof v === "string") return v
  return JSON.stringify(v)
}

function targetText(e: AuditEntry): string | null {
  const m = e.metadata ?? {}
  const label = m.target_label as string | undefined
  const type = m.target_type as string | undefined
  if (label) return type === "user" ? `@${label.replace(/^@/, "")}` : label
  if (e.target_id) return `${type ?? "item"} ${e.target_id.slice(0, 8)}`
  return null
}

/** Details that aren't before/after or the target, e.g. subject, count, reason. */
function otherDetails(m: Record<string, any> | null): Array<[string, unknown]> {
  if (!m) return []
  return Object.entries(m).filter(
    ([k, v]) => !["before", "after", "target_type", "target_label", "source"].includes(k) && v !== null && typeof v !== "object",
  )
}

function Changes({ before, after }: { before?: Record<string, unknown>; after?: Record<string, unknown> }) {
  const keys = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])]
  if (keys.length === 0) return null
  return (
    <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
      {keys.map((k) => (
        <div key={k} className="contents">
          <dt className="font-medium text-[#2c2420]/60">{k.replace(/_/g, " ")}</dt>
          <dd className="min-w-0 break-words text-[#2c2420]/80">
            {before !== undefined && <span className="line-through decoration-[#2c2420]/30">{show(before?.[k])}</span>}
            {before !== undefined && after !== undefined && <span aria-hidden="true"> → </span>}
            {before !== undefined && after !== undefined && <span className="sr-only"> changed to </span>}
            {after !== undefined && <span>{show(after?.[k])}</span>}
          </dd>
        </div>
      ))}
    </dl>
  )
}

export default function AdminAuditLogPage() {
  const [data, setData] = useState<AuditData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [page, setPage] = useState(1)
  const [actor, setActor] = useState("")
  const [action, setAction] = useState("")
  const [tab, setTab] = useState<"audit" | "logins">("audit")

  const fetchData = useCallback(async () => {
    setIsLoading(true)
    setError(null)
    try {
      const qs = new URLSearchParams({ page: String(page) })
      if (actor) qs.set("actor", actor)
      if (action) qs.set("action", action)
      const res = await fetch(`/api/admin/audit-log?${qs}`)
      if (res.ok) setData(await res.json())
      else setError("the audit log couldn't be loaded. try again in a moment.")
    } catch {
      setError("the audit log couldn't be loaded. try again in a moment.")
    }
    setIsLoading(false)
  }, [page, actor, action])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  const filtered = actor !== "" || action !== ""

  return (
    <div className="p-4 lg:p-8 max-w-[1100px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div className="flex items-center gap-3 min-w-0">
          <Button variant="ghost" size="icon" asChild>
            <Link href="/admin" aria-label="back to admin">
              <ArrowLeft className="h-5 w-5" />
            </Link>
          </Button>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold text-[#2c2420]">audit log</h1>
            <p className="text-sm text-[#2c2420]/60">every admin action, newest first. entries can't be edited or deleted.</p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={fetchData}>
          <RefreshCw className="h-4 w-4 mr-2" />
          refresh
        </Button>
      </div>

      <div className="flex flex-wrap gap-2 mb-4" role="tablist">
        <button
          role="tab"
          aria-selected={tab === "audit"}
          onClick={() => setTab("audit")}
          className={`px-4 py-2 text-sm font-medium rounded-lg ${tab === "audit" ? "bg-[#2c2420] text-white" : "bg-white/60 text-[#2c2420]/70 hover:bg-white"}`}
        >
          <Shield className="h-4 w-4 inline mr-2" />
          admin actions
        </button>
        <button
          role="tab"
          aria-selected={tab === "logins"}
          onClick={() => setTab("logins")}
          className={`px-4 py-2 text-sm font-medium rounded-lg ${tab === "logins" ? "bg-[#2c2420] text-white" : "bg-white/60 text-[#2c2420]/70 hover:bg-white"}`}
        >
          <LogIn className="h-4 w-4 inline mr-2" />
          sign-ins
        </button>
      </div>

      {tab === "audit" && (
        <div className="flex flex-wrap items-end gap-3 mb-4">
          <label className="flex flex-col gap-1 text-sm text-[#2c2420]/70 w-full sm:w-auto">
            person
            <select
              value={actor}
              onChange={(e) => {
                setActor(e.target.value)
                setPage(1)
              }}
              className="h-10 w-full sm:w-auto rounded-lg border border-[#2c2420]/15 bg-white px-3 text-[#2c2420]"
            >
              <option value="">everyone</option>
              {data?.people.map((p) => (
                <option key={p.id} value={p.id}>
                  {personName(p)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm text-[#2c2420]/70 w-full sm:w-auto">
            action
            <select
              value={action}
              onChange={(e) => {
                setAction(e.target.value)
                setPage(1)
              }}
              className="h-10 w-full sm:w-auto rounded-lg border border-[#2c2420]/15 bg-white px-3 text-[#2c2420]"
            >
              <option value="">all actions</option>
              {data?.actions.map((a) => (
                <option key={a.action} value={a.action}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
          {filtered && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setActor("")
                setAction("")
                setPage(1)
              }}
            >
              clear filters
            </Button>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="mb-4 rounded-lg bg-red-50 p-4 text-sm text-red-700">
          {error}
        </p>
      )}

      {isLoading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-8 w-8 animate-spin text-[#ffb88c]" aria-label="loading" />
        </div>
      ) : (
        data && (
          <>
            {tab === "audit" && (
              <div className="bg-white/70 dark:bg-card/70 backdrop-blur rounded-2xl border border-[#2c2420]/5">
                <p className="px-4 pt-4 text-xs text-[#2c2420]/50">
                  {data.total} {data.total === 1 ? "entry" : "entries"}
                  {filtered ? " match" : ""}
                </p>
                <ol className="divide-y divide-[#2c2420]/5">
                  {data.logs.length === 0 && (
                    <li className="p-8 text-center text-[#2c2420]/50">
                      {filtered ? "nothing matches these filters." : "no admin actions recorded yet."}
                    </li>
                  )}
                  {data.logs.map((e) => {
                    const m = e.metadata ?? {}
                    const target = targetText(e)
                    const extras = otherDetails(m)
                    return (
                      <li key={e.id} className="p-4">
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                          <span className="font-medium text-[#2c2420]">{personName(e.actor)}</span>
                          <span className={DANGER.has(e.action) ? "text-red-700" : "text-[#2c2420]/80"}>{e.label}</span>
                          {target && <span className="font-medium text-[#2c2420] break-all">{target}</span>}
                        </div>
                        <p className="mt-1 text-xs text-[#2c2420]/50">
                          <time dateTime={e.created_at}>{exactTime(e.created_at)}</time>
                          {m.source === "database" && " · recorded by the database"}
                        </p>
                        {extras.length > 0 && (
                          <p className="mt-1 text-xs text-[#2c2420]/70 break-words">
                            {extras.map(([k, v]) => `${k.replace(/_/g, " ")}: ${String(v)}`).join(" · ")}
                          </p>
                        )}
                        <Changes before={m.before} after={m.after} />
                      </li>
                    )
                  })}
                </ol>

                {data.totalPages > 1 && (
                  <div className="flex items-center justify-center gap-2 p-4 border-t border-[#2c2420]/5">
                    <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                      newer
                    </Button>
                    <span className="text-sm text-[#2c2420]/60">
                      page {page} of {data.totalPages}
                    </span>
                    <Button variant="outline" size="sm" disabled={page >= data.totalPages} onClick={() => setPage((p) => p + 1)}>
                      older
                    </Button>
                  </div>
                )}
              </div>
            )}

            {tab === "logins" && (
              <div className="bg-white/70 dark:bg-card/70 backdrop-blur rounded-2xl border border-[#2c2420]/5">
                <ol className="divide-y divide-[#2c2420]/5">
                  {data.loginEvents.length === 0 && <li className="p-8 text-center text-[#2c2420]/50">no sign-ins recorded.</li>}
                  {data.loginEvents.map((ev) => (
                    <li key={ev.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 p-4">
                      <span className="font-medium text-[#2c2420]">{personName(ev.person)}</span>
                      <span className="text-xs text-[#2c2420]/50">
                        <time dateTime={ev.created_at}>{exactTime(ev.created_at)}</time>
                        {ev.revoked ? " · signed out by \"that wasn't me\"" : ""}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </>
        )
      )}
    </div>
  )
}
