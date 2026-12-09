import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { SiteHeader } from "@/components/site/site-header"
import { SiteFooter } from "@/components/site/site-footer"
import { SETTLED_HEADING, formatPollDate, percent, type PublicPoll } from "@/lib/polls"

type Params = { params: Promise<{ slug: string }> }

async function getPoll(slug: string): Promise<PublicPoll | null> {
  if (!/^[a-z0-9-]{1,80}$/.test(slug)) return null
  const supabase = await createClient()
  const { data, error } = await supabase.rpc("poll_public", { p_slug: slug })
  if (error || !data) return null
  return data as PublicPoll
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const poll = await getPoll((await params).slug)
  if (!poll) return { title: "Poll — Tinerary" }
  return {
    title: `${poll.state === "closed" ? "It’s settled: " : ""}${poll.question} — Tinerary`,
    description:
      poll.state === "closed" && poll.outcome ? `${poll.outcome}. ${poll.follow_up ?? ""}`.trim() : poll.question,
  }
}

/**
 * A poll's public page. While voting is on it only says so (votes come from
 * the emailed link). Once the poll is closed it shows the outcome and what
 * Tinerary is doing about it.
 */
export default async function PollPage({ params }: Params) {
  const poll = await getPoll((await params).slug)
  if (!poll) notFound()

  const closed = poll.state === "closed"
  const total = poll.total_votes ?? 0

  return (
    <div className="brand-page flex min-h-screen flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-2xl flex-1 px-5 pb-20 pt-10">
        {closed ? (
          <>
            <h1 className="brand-heading normal-case text-4xl sm:text-6xl">{SETTLED_HEADING}</h1>
            <p className="mt-4 text-lg text-brand-muted">{poll.question}</p>

            <section className="bg-brand mt-8 rounded-3xl border-2 border-brand-ink p-6 shadow-[5px_5px_0_var(--brand-ink)] sm:p-8">
              <p className="brand-eyebrow">The outcome</p>
              <p className="brand-heading normal-case mt-1 text-3xl sm:text-4xl">{poll.outcome}</p>
            </section>

            <section className="mt-8">
              <h2 className="brand-heading text-xl">What we’re doing about it</h2>
              <p className="mt-2 text-lg">{poll.follow_up}</p>
            </section>

            <section className="mt-10">
              <h2 className="brand-heading text-xl">How the vote went</h2>
              <ul className="mt-4 space-y-3">
                {poll.options.map((option) => {
                  const share = percent(option.votes ?? 0, total)
                  return (
                    <li key={option.id}>
                      <div className="flex items-baseline justify-between gap-4">
                        <span className={option.is_outcome ? "font-bold" : ""}>{option.label}</span>
                        <span className="shrink-0 text-sm text-brand-muted">
                          {share}% · {option.votes ?? 0} {(option.votes ?? 0) === 1 ? "vote" : "votes"}
                        </span>
                      </div>
                      <div className="mt-1.5 h-3 overflow-hidden rounded-full border-[1.5px] border-brand-ink bg-white" aria-hidden="true">
                        <div className={option.is_outcome ? "bg-brand h-full" : "h-full bg-brand-line"} style={{ width: `${share}%` }} />
                      </div>
                    </li>
                  )
                })}
              </ul>
              <p className="mt-4 text-sm text-brand-muted">
                {total} {total === 1 ? "vote" : "votes"} in total. One vote per email address.
              </p>
            </section>
          </>
        ) : (
          <>
            <p className="brand-eyebrow text-brand-muted">Early-access poll</p>
            <h1 className="brand-heading normal-case mt-2 text-3xl sm:text-5xl">{poll.question}</h1>
            <ul className="mt-8 space-y-3">
              {poll.options.map((option) => (
                <li key={option.id} className="brand-card-flat px-5 py-4 text-lg font-semibold">
                  {option.label}
                </li>
              ))}
            </ul>
            <p className="mt-8 text-brand-muted">
              {poll.state === "scheduled" && `Voting opens ${formatPollDate(poll.opens_at)}.`}
              {poll.state === "open" &&
                `Voting is open until ${formatPollDate(poll.closes_at)}. Vote with the link in your email: one vote per address, no account needed.`}
              {poll.state === "ended" && "Voting has ended. The result will be posted here."}
            </p>
          </>
        )}
      </main>
      <SiteFooter />
    </div>
  )
}
