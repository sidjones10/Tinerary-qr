"use client"

import { useState } from "react"
import { CheckCircle, Circle, Loader2, Users, XCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { bulkSendReady } from "@/lib/bulk-email-gate"

/**
 * Email everyone (story 77). Steps run in order and each one must be done
 * before "send" is enabled: pick the email, preview it exactly as recipients
 * see it, send a test to yourself, run the dry run, then type the recipient
 * count. Changing the email starts over.
 */

const TEMPLATES = [
  // Story 115: asked once, of people who were never asked.
  { value: "one_question", label: "one question: do you want marketing emails?" },
  { value: "whats_new", label: "what's new" },
  { value: "event_planning", label: "got an event coming up" },
  { value: "season_planning", label: "season planning (season from the send date)" },
  // Story 104: a service notice, not marketing. Goes to every account from before the change.
  { value: "terms_update", label: "terms and privacy changed (accounts from before the change)" },
]

/** Service notices go to every account from before the change; everything else only to people with marketing emails on. */
const EVERY_ACCOUNT = new Set(["terms_update"])

/** Who gets it, in words: under the picker, after the dry run and before sending. */
function whoGets(template: string): { about: string; count: string; send: string } {
  if (EVERY_ACCOUNT.has(template)) {
    return {
      about: "a service notice: goes to every account that agreed to the old terms, minus our test accounts and addresses that bounced or marked us as spam.",
      count: "with an account",
      send: "every account that agreed to the old terms",
    }
  }
  if (template === "one_question") {
    return {
      about: "goes once to people who were never asked and have confirmed their email, minus test accounts and addresses that bounced or marked us as spam. nobody gets it twice.",
      count: "never asked",
      send: "everyone never asked",
    }
  }
  return {
    about: "goes only to people who said yes to marketing emails, minus addresses that bounced or marked us as spam.",
    count: "with marketing emails on",
    send: "everyone with marketing emails on",
  }
}

interface Recipient {
  id: string
  email: string
  name: string | null
}

async function call(body: Record<string, unknown>) {
  const res = await fetch("/api/admin/bulk-email", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  const data = await res
    .json()
    .catch(() => ({ success: false, error: "the server did not answer" }))
  return { ok: res.ok && data.success, data }
}

function Step({
  n,
  done,
  title,
  children,
}: {
  n: number
  done: boolean
  title: string
  children: React.ReactNode
}) {
  return (
    <li className="border-t border-[#2c2420]/5 pt-4 first:border-0 first:pt-0">
      <div className="flex items-center gap-2 mb-2">
        {done ? (
          <CheckCircle className="h-4 w-4 text-green-600" aria-hidden />
        ) : (
          <Circle className="h-4 w-4 text-[#2c2420]/30" aria-hidden />
        )}
        <span className="text-sm font-semibold text-[#2c2420]">
          {n}. {title}
        </span>
        {done && <span className="sr-only">(done)</span>}
      </div>
      <div className="pl-6">{children}</div>
    </li>
  )
}

export function BulkEmailFlow({ onSent }: { onSent?: () => void }) {
  const [template, setTemplate] = useState("whats_new")
  const [preview, setPreview] = useState<{ subject: string; html: string } | null>(null)
  const [testSentTo, setTestSentTo] = useState<string | null>(null)
  const [dryRun, setDryRun] = useState<{
    count: number
    suppressed: number
    recipients: Recipient[]
  } | null>(null)
  const [typed, setTyped] = useState("")
  const [busy, setBusy] = useState<null | "preview" | "test" | "dry_run" | "send">(null)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<{ sent: number; failed: number } | null>(null)
  // What still stops a real send (story 47): the pause, no postal address.
  const [blockers, setBlockers] = useState<string[]>([])

  const startOver = (next: string) => {
    setTemplate(next)
    setPreview(null)
    setTestSentTo(null)
    setDryRun(null)
    setTyped("")
    setError(null)
    setResult(null)
  }

  const run = async (action: "preview" | "test" | "dry_run") => {
    setBusy(action)
    setError(null)
    const { ok, data } = await call({ action, template })
    setBusy(null)
    if (Array.isArray(data.blockers)) setBlockers(data.blockers)
    if (!ok) return setError(data.error || "something went wrong")
    if (action === "preview") setPreview({ subject: data.subject, html: data.html })
    if (action === "test") setTestSentTo(data.sentTo)
    if (action === "dry_run") {
      setDryRun({ count: data.count, suppressed: data.suppressed, recipients: data.recipients })
      setTyped("")
    }
  }

  const ready = bulkSendReady({
    previewed: !!preview,
    testSent: !!testSentTo,
    dryRunCount: dryRun?.count ?? null,
    typed,
    sending: busy === "send",
    blocked: blockers.length > 0,
  })

  const send = async () => {
    if (!ready) return
    setBusy("send")
    setError(null)
    const { ok, data } = await call({ action: "send", template, confirmCount: typed })
    setBusy(null)
    if (Array.isArray(data.blockers)) setBlockers(data.blockers)
    if (!ok) {
      // The audience changed since the dry run: make them look again.
      if (typeof data.count === "number") {
        setDryRun(null)
        setTyped("")
      }
      return setError(data.error || "nothing was sent")
    }
    setResult({ sent: data.stats.sent, failed: data.stats.failed })
    setPreview(null)
    setTestSentTo(null)
    setDryRun(null)
    setTyped("")
    onSent?.()
  }

  const label = TEMPLATES.find((t) => t.value === template)?.label

  return (
    <section
      aria-labelledby="bulk-email-heading"
      className="bg-white/70 dark:bg-card/70 backdrop-blur rounded-2xl border border-[#2c2420]/5 p-5 mb-6"
    >
      <h3
        id="bulk-email-heading"
        className="text-sm font-semibold text-[#2c2420] flex items-center gap-2 mb-1"
      >
        <Users className="h-4 w-4 text-[#D4792C]" />
        email everyone
      </h3>
      <p className="text-xs text-[#2c2420]/50 mb-4">
        {whoGets(template).about}
      </p>

      {blockers.length > 0 && (
        <div role="status" className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3">
          <p className="text-sm font-semibold text-[#2c2420] mb-1">sending is off</p>
          <ul className="list-disc pl-5 text-sm text-[#2c2420]/80 space-y-1">
            {blockers.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </div>
      )}

      <ol className="space-y-4">
        <Step n={1} done={!!preview} title="pick the email">
          <select
            aria-label="email to send"
            value={template}
            onChange={(e) => startOver(e.target.value)}
            disabled={!!busy}
            className="w-full max-w-sm px-3 py-2.5 text-sm rounded-xl bg-white dark:bg-card border border-[#2c2420]/10 text-[#2c2420]"
          >
            {TEMPLATES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </Step>

        <Step n={2} done={!!preview} title="preview it as recipients will see it">
          <Button size="sm" variant="outline" onClick={() => run("preview")} disabled={!!busy}>
            {busy === "preview" && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {preview ? "refresh preview" : "show preview"}
          </Button>
          {preview && (
            <div className="mt-3">
              <p className="text-xs text-[#2c2420]/60 mb-1">
                subject: <span className="font-medium text-[#2c2420]">{preview.subject}</span>
              </p>
              <p className="text-xs text-[#2c2420]/40 mb-2">
                shown with your name; each person sees their own.
              </p>
              <iframe
                title="email preview"
                srcDoc={preview.html}
                sandbox=""
                className="w-full h-[480px] rounded-xl border border-[#2c2420]/10 bg-white"
              />
            </div>
          )}
        </Step>

        <Step n={3} done={!!testSentTo} title="send a test to me">
          <Button
            size="sm"
            variant="outline"
            onClick={() => run("test")}
            disabled={!!busy || !preview}
          >
            {busy === "test" && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            send a test to me
          </Button>
          {testSentTo && (
            <p className="text-xs text-green-700 mt-2">
              test sent to {testSentTo}. check it looks right.
            </p>
          )}
        </Step>

        <Step n={4} done={!!dryRun} title="dry run: see who gets it">
          <Button
            size="sm"
            variant="outline"
            onClick={() => run("dry_run")}
            disabled={!!busy || !testSentTo}
          >
            {busy === "dry_run" && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {dryRun ? "run the dry run again" : "run the dry run"}
          </Button>
          <p className="text-xs text-[#2c2420]/40 mt-1">lists recipients and sends nothing.</p>
          {dryRun && (
            <div className="mt-3">
              <p className="text-sm text-[#2c2420]">
                <strong>{dryRun.count}</strong> {dryRun.count === 1 ? "person" : "people"}{" "}
                {whoGets(template).count}
                {dryRun.suppressed > 0 && <>, {dryRun.suppressed} suppressed left out</>}.
              </p>
              {dryRun.count > 0 && (
                <ul className="mt-2 max-h-48 overflow-y-auto rounded-xl border border-[#2c2420]/10 divide-y divide-[#2c2420]/5 text-xs">
                  {dryRun.recipients.map((r) => (
                    <li key={r.id} className="px-3 py-1.5 flex justify-between gap-3">
                      <span className="truncate text-[#2c2420]">{r.name || "someone"}</span>
                      <span className="truncate text-[#2c2420]/50">{r.email}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </Step>

        <Step n={5} done={false} title="confirm and send">
          {dryRun && dryRun.count > 0 ? (
            <div className="rounded-xl border border-red-200 bg-red-50/60 p-3">
              <p className="text-sm text-[#2c2420] mb-2">
                this sends &ldquo;{label}&rdquo; to <strong>{dryRun.count}</strong>{" "}
                {dryRun.count === 1 ? "person" : "people"}:{" "}
                {whoGets(template).send}, minus{" "}
                {dryRun.suppressed} suppressed {dryRun.suppressed === 1 ? "address" : "addresses"}.
                it can&rsquo;t be undone.
              </p>
              <label className="block text-xs text-[#2c2420]/70 mb-1" htmlFor="bulk-confirm">
                type {dryRun.count} to enable send
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id="bulk-confirm"
                  inputMode="numeric"
                  autoComplete="off"
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  disabled={!!busy}
                  className="w-32 px-3 py-2 text-sm rounded-xl bg-white border border-[#2c2420]/20 text-[#2c2420]"
                />
                <Button
                  size="sm"
                  onClick={send}
                  disabled={!ready}
                  className="bg-red-600 hover:bg-red-700 text-white disabled:opacity-40"
                >
                  {busy === "send" && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                  {busy === "send" ? "sending…" : `send to ${dryRun.count}`}
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-xs text-[#2c2420]/40">
              {dryRun ? "nobody to send to." : "finish the steps above first."}
            </p>
          )}
        </Step>
      </ol>

      {error && (
        <p role="alert" className="mt-4 text-sm text-red-600 flex items-center gap-1">
          <XCircle className="h-4 w-4" />
          {error}
        </p>
      )}
      {result && (
        <p role="status" className="mt-4 text-sm text-green-700 flex items-center gap-1">
          <CheckCircle className="h-4 w-4" />
          sent {result.sent}
          {result.failed > 0 && <span className="text-red-600">, {result.failed} failed</span>}
        </p>
      )}
    </section>
  )
}
