"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { ArrowLeft, Loader2, RefreshCw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { RevealEmail } from "@/components/admin/reveal-email"
import { waitlistSourceLabel } from "@/lib/beta-waitlist"

/**
 * Everyone who asked to be invited to the beta, newest first, and which link
 * they came from. Read-only. Emails are masked until revealed (story 81).
 */

interface WaitlistPerson {
  id: string
  email: string
  instagram_handle: string | null
  city: string | null
  source: string | null
  created_at: string
  invited_at: string | null
}

interface WaitlistData {
  people: WaitlistPerson[]
  total: number
  invited: number
  bySource: Array<{ source: string | null; count: number }>
  page: number
  totalPages: number
}

const LOAD_FAILED = "the waitlist couldn't be loaded. try again in a moment."

function exactTime(d: string): string {
  return new Date(d)
    .toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
    .toLowerCase()
}

export default function AdminWaitlistPage() {
  const [data, setData] = useState<WaitlistData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [page, setPage] = useState(1)

  const fetchData = useCallback(async () => {
    setIsLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/admin/waitlist?page=${page}`)
      if (res.ok) setData(await res.json())
      else setError(LOAD_FAILED)
    } catch {
      setError(LOAD_FAILED)
    }
    setIsLoading(false)
  }, [page])

  useEffect(() => {
    fetchData()
  }, [fetchData])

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
            <h1 className="text-2xl font-bold text-[#2c2420]">beta waitlist</h1>
            <p className="text-sm text-[#2c2420]/60">everyone who asked for an invite, newest first. revealing an email is logged.</p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={fetchData}>
          <RefreshCw className="h-4 w-4 mr-2" />
          refresh
        </Button>
      </div>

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
        data &&
        !error && (
          <>
            <section aria-label="totals" className="mb-4 rounded-2xl border border-[#2c2420]/5 bg-white/70 dark:bg-card/70 p-4">
              <p className="text-[#2c2420]">
                <span className="text-2xl font-bold">{data.total}</span> {data.total === 1 ? "person" : "people"} on the list
                {" · "}
                {data.invited} invited
              </p>
              {data.bySource.length > 0 && (
                <>
                  <h2 className="mt-3 text-xs font-semibold text-[#2c2420]/60">where they came from</h2>
                  <ul className="mt-1 flex flex-wrap gap-2 text-sm text-[#2c2420]/80">
                    {data.bySource.map((s) => (
                      <li key={s.source ?? ""} className="rounded-lg bg-[#ffb88c]/15 px-2 py-1 break-all">
                        {waitlistSourceLabel(s.source)}: {s.count}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>

            <div className="rounded-2xl border border-[#2c2420]/5 bg-white/70 dark:bg-card/70">
              <ol className="divide-y divide-[#2c2420]/5">
                {data.people.length === 0 && <li className="p-8 text-center text-[#2c2420]/60">nobody on the waitlist yet.</li>}
                {data.people.map((p) => (
                  <li key={p.id} className="p-4" data-testid="waitlist-person">
                    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[#2c2420]">
                      <RevealEmail waitlistId={p.id} masked={p.email} className="font-medium break-all" />
                      {p.instagram_handle && (
                        <a
                          href={`https://www.instagram.com/${p.instagram_handle}/`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sm underline break-all"
                        >
                          @{p.instagram_handle}
                        </a>
                      )}
                      {p.city && <span className="as-typed text-sm break-words">{p.city}</span>}
                    </div>
                    <p className="mt-1 text-xs text-[#2c2420]/60 break-words">
                      joined <time dateTime={p.created_at}>{exactTime(p.created_at)}</time>
                      {" · link: "}
                      {waitlistSourceLabel(p.source)}
                      {p.invited_at && (
                        <>
                          {" · invited "}
                          <time dateTime={p.invited_at}>{exactTime(p.invited_at)}</time>
                        </>
                      )}
                    </p>
                  </li>
                ))}
              </ol>

              {data.totalPages > 1 && (
                <div className="flex items-center justify-center gap-2 p-4 border-t border-[#2c2420]/5">
                  <Button variant="outline" size="sm" disabled={data.page <= 1} onClick={() => setPage(data.page - 1)}>
                    newer
                  </Button>
                  <span className="text-sm text-[#2c2420]/60">
                    page {data.page} of {data.totalPages}
                  </span>
                  <Button variant="outline" size="sm" disabled={data.page >= data.totalPages} onClick={() => setPage(data.page + 1)}>
                    older
                  </Button>
                </div>
              )}
            </div>
          </>
        )
      )}
    </div>
  )
}
