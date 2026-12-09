"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { createClient } from "@/lib/supabase/client"
import { SiteHeader } from "@/components/site/site-header"
import { pollHref, voteMessage, type PublicPoll, type VoteResult } from "@/lib/polls"

type Phase = "loading" | "invalid" | "ready" | "submitting" | "done"

/** The ballot behind a signed email link: pick one option, vote once. */
export function PollBallot({ slug }: { slug: string }) {
  const params = useSearchParams()
  const email = params?.get("e") || ""
  const sig = params?.get("s") || ""

  const [phase, setPhase] = useState<Phase>("loading")
  const [poll, setPoll] = useState<PublicPoll | null>(null)
  const [choice, setChoice] = useState("")
  const [message, setMessage] = useState("")
  const [error, setError] = useState("")

  useEffect(() => {
    let cancelled = false
    const supabase = createClient()
    Promise.all([
      supabase.rpc("poll_public", { p_slug: slug }),
      supabase.rpc("poll_ballot", { p_slug: slug, p_email: email, p_sig: sig }),
    ]).then(([publicResult, ballotResult]) => {
      if (cancelled) return
      const data = publicResult.data as PublicPoll | null
      const ballot = ballotResult.data as { valid: boolean; state?: string; voted?: boolean } | null
      if (!data || !ballot?.valid) {
        setPhase("invalid")
        return
      }
      setPoll(data)
      if (ballot.voted) {
        setMessage(voteMessage("already"))
        setPhase("done")
      } else if (ballot.state !== "open") {
        setMessage(voteMessage("not_open"))
        setPhase("done")
      } else {
        setPhase("ready")
      }
    })
    return () => {
      cancelled = true
    }
  }, [slug, email, sig])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (phase !== "ready") return
    if (!choice) {
      setError("Pick one option to vote.")
      return
    }
    setPhase("submitting")
    setError("")
    const { data, error: rpcError } = await createClient().rpc("poll_cast_vote", {
      p_slug: slug,
      p_email: email,
      p_sig: sig,
      p_option_id: choice,
    })
    if (rpcError) {
      setPhase("ready")
      setError("Your vote didn’t go through. Try again.")
      return
    }
    setMessage(voteMessage(data as VoteResult))
    setPhase("done")
  }

  return (
    <div className="brand-page flex min-h-screen flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-xl flex-1 px-5 pb-20 pt-10">
        {phase === "loading" && (
          <p role="status" className="text-brand-muted">
            Checking your link…
          </p>
        )}

        {phase === "invalid" && (
          <>
            <h1 className="brand-heading text-3xl">This voting link isn’t valid</h1>
            <p className="mt-3 text-brand-muted">
              Open the link from your email again. Each link works for one address and one poll.
            </p>
          </>
        )}

        {poll && phase !== "loading" && phase !== "invalid" && (
          <>
            <p className="brand-eyebrow text-brand-muted">Early-access poll</p>
            <h1 className="brand-heading normal-case mt-2 text-3xl sm:text-4xl">{poll.question}</h1>

            {phase === "done" ? (
              <div className="brand-card mt-8 p-6" role="status">
                <p className="text-lg font-semibold">{message}</p>
                <Link href={pollHref(poll.slug)} className="btn-brand-outline mt-5">
                  See the poll
                </Link>
              </div>
            ) : (
              <form onSubmit={submit} className="mt-8" noValidate>
                <fieldset>
                  <legend className="text-sm text-brand-muted">Pick one. Voting as {email}.</legend>
                  <div className="mt-4 space-y-3">
                    {poll.options.map((option) => (
                      <label
                        key={option.id}
                        className={`flex min-h-[56px] cursor-pointer items-center gap-3 rounded-2xl border-2 border-brand-ink px-4 py-3 text-lg font-semibold ${
                          choice === option.id ? "bg-brand shadow-[4px_4px_0_var(--brand-ink)]" : "bg-white"
                        }`}
                      >
                        <input
                          type="radio"
                          name="option"
                          value={option.id}
                          checked={choice === option.id}
                          onChange={() => {
                            setChoice(option.id)
                            setError("")
                          }}
                          className="h-5 w-5 accent-[var(--brand-ink)]"
                        />
                        {option.label}
                      </label>
                    ))}
                  </div>
                </fieldset>
                {error && (
                  <p role="alert" className="mt-4 font-semibold">
                    {error}
                  </p>
                )}
                <button type="submit" disabled={phase === "submitting"} className="btn-brand mt-6 w-full">
                  {phase === "submitting" ? "Sending your vote…" : "Vote"}
                </button>
                <p className="mt-3 text-center text-sm text-brand-muted">One vote per email address. It can’t be changed.</p>
              </form>
            )}
          </>
        )}
      </main>
    </div>
  )
}
