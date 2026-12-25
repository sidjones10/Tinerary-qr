"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import type { MarketingAnswer } from "@/lib/marketing-unsubscribe"

const SAVED: Record<MarketingAnswer, { heading: string; line: string; change: string }> = {
  yes: {
    heading: "you said yes",
    line: "we’ll send you plans, trips and the odd birthday reminder. every email has an unsubscribe link.",
    change: "change it to no thanks",
  },
  no: {
    heading: "you said no thanks",
    line: "we won’t send you marketing emails. you’ll still get emails about plans you’re on and about your account.",
    change: "change it to yes",
  },
}

/** Saves the tapped answer once, then says what was saved and lets them change it (story 115). */
export function MarketingAnswerPage({ userId, token, answer }: { userId: string; token: string; answer: MarketingAnswer }) {
  const [wanted, setWanted] = useState(answer)
  const [state, setState] = useState<"saving" | "saved" | "failed">("saving")
  const started = useRef(false)

  const save = useCallback(
    async (next: MarketingAnswer) => {
      setWanted(next)
      setState("saving")
      try {
        const res = await fetch("/api/marketing-answer", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId, token, answer: next }),
        })
        setState(res.ok ? "saved" : "failed")
      } catch {
        setState("failed")
      }
    },
    [userId, token],
  )

  useEffect(() => {
    if (started.current) return
    started.current = true
    void save(answer)
  }, [answer, save])

  if (state === "saving") return <p role="status" className="text-base text-muted-foreground">saving your answer…</p>

  if (state === "failed") {
    return (
      <>
        <h1 className="text-2xl font-semibold">that didn’t save</h1>
        <p role="alert" className="text-base text-muted-foreground">your answer wasn’t recorded. try again in a minute.</p>
        <Button onClick={() => save(wanted)} className="h-auto min-h-11 self-start whitespace-normal">try again</Button>
      </>
    )
  }

  const saved = SAVED[wanted]
  return (
    <>
      <div role="status" className="flex flex-col gap-4">
        <h1 className="text-2xl font-semibold">{saved.heading}</h1>
        <p className="text-base text-muted-foreground">{saved.line}</p>
      </div>
      <Button variant="outline" onClick={() => save(wanted === "yes" ? "no" : "yes")} className="h-auto min-h-11 self-start whitespace-normal">
        {saved.change}
      </Button>
      <a href="/settings?section=notifications" className="text-base underline">
        email settings
      </a>
    </>
  )
}
