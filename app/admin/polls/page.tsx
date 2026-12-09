"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { createClient } from "@/lib/supabase/client"
import { cleanOptions, followUpError, pollDraftError, pollHref, slugify, toCsv, voteLink } from "@/lib/polls"

interface PollRow {
  id: string
  slug: string
  question: string
  opens_at: string
  closes_at: string
  status: "draft" | "open" | "closed"
  follow_up: string | null
  poll_options: { id: string; label: string; sort_order: number }[]
}

interface Tally {
  option_id: string
  label: string
  votes: number
}

const FIELD = "w-full rounded-md border bg-background px-3 py-2 text-sm"
const BUTTON = "rounded-md border px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50"

/**
 * Internal: make a poll for the early-access list, export its signed voting
 * links for the email, watch the count and close it. The database refuses
 * anyone who is not an admin, and refuses to close a poll without the
 * "what we're doing about it" line.
 */
export default function AdminPollsPage() {
  const [polls, setPolls] = useState<PollRow[] | null>(null)
  const [tallies, setTallies] = useState<Record<string, Tally[]>>({})
  const [notice, setNotice] = useState("")
  const [error, setError] = useState("")

  const [question, setQuestion] = useState("")
  const [options, setOptions] = useState(["", ""])
  const [opensAt, setOpensAt] = useState("")
  const [closesAt, setClosesAt] = useState("")
  const [saving, setSaving] = useState(false)

  const [followUps, setFollowUps] = useState<Record<string, string>>({})
  const [outcomes, setOutcomes] = useState<Record<string, string>>({})

  const load = useCallback(async () => {
    const supabase = createClient()
    const { data, error: loadError } = await supabase
      .from("polls")
      .select("id, slug, question, opens_at, closes_at, status, follow_up, poll_options(id, label, sort_order)")
      .order("created_at", { ascending: false })
    if (loadError) {
      setError("Couldn't load polls. Refresh to try again.")
      return
    }
    const rows = (data ?? []) as PollRow[]
    setPolls(rows)
    const next: Record<string, Tally[]> = {}
    await Promise.all(
      rows
        .filter((p) => p.status !== "draft")
        .map(async (p) => {
          const { data: tally } = await supabase.rpc("poll_admin_results", { p_poll_id: p.id })
          next[p.id] = (tally as Tally[]) ?? []
        }),
    )
    setTallies(next)
  }, [])

  useEffect(() => {
    load()
  }, [load])

  function say(message: string) {
    setNotice(message)
    setError("")
  }
  function fail(message: string) {
    setError(message)
    setNotice("")
  }

  async function createPoll(e: React.FormEvent) {
    e.preventDefault()
    const problem = pollDraftError({ question, options, opensAt, closesAt })
    if (problem) return fail(problem)
    setSaving(true)
    const supabase = createClient()
    const { data: auth } = await supabase.auth.getUser()
    const slug = `${slugify(question) || "poll"}-${Date.now().toString(36).slice(-4)}`
    const { data: poll, error: pollError } = await supabase
      .from("polls")
      .insert({
        slug,
        question: question.trim(),
        opens_at: new Date(opensAt).toISOString(),
        closes_at: new Date(closesAt).toISOString(),
        created_by: auth.user?.id ?? null,
      })
      .select("id")
      .single()
    if (pollError || !poll) {
      setSaving(false)
      return fail(pollError?.message || "Couldn't save the poll.")
    }
    const { error: optionError } = await supabase
      .from("poll_options")
      .insert(cleanOptions(options).map((label, index) => ({ poll_id: poll.id, label, sort_order: index + 1 })))
    setSaving(false)
    if (optionError) return fail(optionError.message)
    setQuestion("")
    setOptions(["", ""])
    setOpensAt("")
    setClosesAt("")
    say("Saved as a draft. Nothing is public until you open it.")
    load()
  }

  async function openPoll(poll: PollRow) {
    if (!confirm(`Open "${poll.question}"? Its page becomes public and its options can no longer be edited.`)) return
    const { error: openError } = await createClient().from("polls").update({ status: "open" }).eq("id", poll.id)
    if (openError) return fail(openError.message)
    say("Poll opened. Export the voting links and send the email.")
    load()
  }

  async function exportLinks(poll: PollRow) {
    const { data, error: linkError } = await createClient().rpc("poll_vote_links", { p_poll_id: poll.id })
    if (linkError) return fail(linkError.message)
    const rows = (data as { email: string; sig: string }[]) ?? []
    const csv = toCsv([
      ["email", "vote_link"],
      ...rows.map((row) => [row.email, voteLink(window.location.origin, poll.slug, row.email, row.sig)]),
    ])
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }))
    const a = document.createElement("a")
    a.href = url
    a.download = `${poll.slug}-vote-links.csv`
    a.click()
    URL.revokeObjectURL(url)
    say(`Exported ${rows.length} signed links: one per early-access address.`)
  }

  async function closePoll(poll: PollRow) {
    const line = followUps[poll.id] ?? ""
    const problem = followUpError(line)
    if (problem) return fail(problem)
    const { error: closeError } = await createClient().rpc("poll_close", {
      p_poll_id: poll.id,
      p_follow_up: line.trim(),
      p_outcome_option_id: outcomes[poll.id] || null,
    })
    if (closeError) return fail(closeError.message)
    say("Poll closed. Its results page is live.")
    load()
  }

  return (
    <div className="mx-auto max-w-4xl p-6">
      <h1 className="text-2xl font-bold">Polls</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Ask the early-access list one question. People vote from a signed link in the email, one vote per address, no
        account. A poll can&apos;t be closed without the &ldquo;what we&apos;re doing about it&rdquo; line.
      </p>

      {notice && (
        <p role="status" className="mt-4 rounded-md border border-green-600 bg-green-50 px-3 py-2 text-sm text-green-900">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-4 rounded-md border border-red-600 bg-red-50 px-3 py-2 text-sm text-red-900">
          {error}
        </p>
      )}

      <form onSubmit={createPoll} className="mt-6 space-y-4 rounded-lg border bg-card p-4" noValidate>
        <h2 className="text-lg font-semibold">New poll</h2>
        <div>
          <label htmlFor="poll-question" className="mb-1 block text-sm font-medium">
            Question
          </label>
          <input id="poll-question" className={FIELD} value={question} maxLength={200} onChange={(e) => setQuestion(e.target.value)} />
        </div>
        <fieldset>
          <legend className="mb-1 text-sm font-medium">Options (2 to 5)</legend>
          <div className="space-y-2">
            {options.map((value, index) => (
              <div key={index} className="flex gap-2">
                <input
                  aria-label={`Option ${index + 1}`}
                  className={FIELD}
                  value={value}
                  maxLength={120}
                  onChange={(e) => setOptions(options.map((o, i) => (i === index ? e.target.value : o)))}
                />
                {options.length > 2 && (
                  <button type="button" className={BUTTON} onClick={() => setOptions(options.filter((_, i) => i !== index))}>
                    Remove
                  </button>
                )}
              </div>
            ))}
          </div>
          {options.length < 5 && (
            <button type="button" className={`${BUTTON} mt-2`} onClick={() => setOptions([...options, ""])}>
              Add an option
            </button>
          )}
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="poll-opens" className="mb-1 block text-sm font-medium">
              Opens
            </label>
            <input id="poll-opens" type="datetime-local" className={FIELD} value={opensAt} onChange={(e) => setOpensAt(e.target.value)} />
          </div>
          <div>
            <label htmlFor="poll-closes" className="mb-1 block text-sm font-medium">
              Closes
            </label>
            <input id="poll-closes" type="datetime-local" className={FIELD} value={closesAt} onChange={(e) => setClosesAt(e.target.value)} />
          </div>
        </div>
        <button type="submit" disabled={saving} className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background disabled:opacity-50">
          {saving ? "Saving…" : "Save as draft"}
        </button>
      </form>

      <h2 className="mt-10 text-lg font-semibold">All polls</h2>
      {polls === null && <p className="mt-3 text-sm text-muted-foreground">Loading…</p>}
      {polls?.length === 0 && <p className="mt-3 text-sm text-muted-foreground">No polls yet.</p>}
      <ul className="mt-3 space-y-4">
        {polls?.map((poll) => {
          const sorted = [...poll.poll_options].sort((a, b) => a.sort_order - b.sort_order)
          const tally = tallies[poll.id]
          return (
            <li key={poll.id} className="rounded-lg border bg-card p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="font-semibold">{poll.question}</h3>
                <span className="rounded-full border px-2 py-0.5 text-xs font-medium uppercase">{poll.status}</span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {new Date(poll.opens_at).toLocaleString()} to {new Date(poll.closes_at).toLocaleString()}
              </p>
              <ul className="mt-3 space-y-1 text-sm">
                {(tally ?? sorted.map((o) => ({ option_id: o.id, label: o.label, votes: 0 }))).map((row) => (
                  <li key={row.option_id} className="flex justify-between gap-4">
                    <span>{row.label}</span>
                    {tally && <span className="tabular-nums">{row.votes}</span>}
                  </li>
                ))}
              </ul>

              <div className="mt-4 flex flex-wrap gap-2">
                {poll.status === "draft" && (
                  <button type="button" className={BUTTON} onClick={() => openPoll(poll)}>
                    Open poll
                  </button>
                )}
                {poll.status !== "draft" && (
                  <>
                    <Link href={pollHref(poll.slug)} className={BUTTON}>
                      Public page
                    </Link>
                    <button type="button" className={BUTTON} onClick={() => exportLinks(poll)}>
                      Export signed vote links (CSV)
                    </button>
                  </>
                )}
              </div>

              {poll.status === "open" && (
                <div className="mt-4 space-y-2 border-t pt-4">
                  <label htmlFor={`follow-${poll.id}`} className="block text-sm font-medium">
                    What we&apos;re doing about it (one line, required to close)
                  </label>
                  <input
                    id={`follow-${poll.id}`}
                    className={FIELD}
                    maxLength={240}
                    value={followUps[poll.id] ?? ""}
                    onChange={(e) => setFollowUps({ ...followUps, [poll.id]: e.target.value })}
                  />
                  <label htmlFor={`outcome-${poll.id}`} className="block text-sm font-medium">
                    Outcome
                  </label>
                  <select
                    id={`outcome-${poll.id}`}
                    className={FIELD}
                    value={outcomes[poll.id] ?? ""}
                    onChange={(e) => setOutcomes({ ...outcomes, [poll.id]: e.target.value })}
                  >
                    <option value="">The option with the most votes</option>
                    {sorted.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  <button type="button" className={BUTTON} onClick={() => closePoll(poll)}>
                    Close poll and publish the result
                  </button>
                </div>
              )}
              {poll.status === "closed" && poll.follow_up && (
                <p className="mt-3 text-sm">
                  <span className="font-medium">What we&apos;re doing about it:</span> {poll.follow_up}
                </p>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
