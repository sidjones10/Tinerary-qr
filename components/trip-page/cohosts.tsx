"use client"

import { useCallback, useEffect, useState } from "react"
import {
  addCohost,
  cancelCohostInvite,
  COHOST_COPY,
  cohostEmailText,
  fetchPlanCohosts,
  inviteCohost,
  removeCohost,
  type CohostPerson,
  type PlanCohosts,
} from "@/lib/cohosts"
import { EXTRAS_ERROR, EXTRAS_FIELD, EXTRAS_PILL } from "./extras-styles"
import { RemoveButton } from "./remove-button"

const ROW = "flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b-[1.5px] border-brand-line py-1 last:border-b-0"

function Name({ person }: { person: CohostPerson }) {
  return (
    <span className="as-typed min-w-0 break-words text-sm font-semibold">
      {person.firstName}
      {person.username && <span className="font-normal text-brand-muted"> @{person.username}</span>}
    </span>
  )
}

/**
 * Story 118: the owner picks co-hosts from the people on the plan who have an
 * account, or by email, and removes them with the same control as an answer.
 */
export function Cohosts({
  tripId,
  refreshKey,
  onChanged,
}: {
  tripId: string
  /** Changes when the answers on the page do. */
  refreshKey: string
  onChanged: () => void
}) {
  const [list, setList] = useState<PlanCohosts | null>(null)
  const [picking, setPicking] = useState(false)
  const [email, setEmail] = useState("")
  const [busy, setBusy] = useState("")
  const [note, setNote] = useState("")
  const [failed, setFailed] = useState("")

  const load = useCallback(async () => setList(await fetchPlanCohosts(tripId)), [tripId])
  useEffect(() => {
    let cancelled = false
    fetchPlanCohosts(tripId).then((next) => !cancelled && setList(next))
    return () => {
      cancelled = true
    }
  }, [tripId, refreshKey])

  if (!list) return null

  const pick = async (person: CohostPerson) => {
    setBusy(person.userId)
    setFailed("")
    setNote("")
    try {
      await addCohost(tripId, person.userId)
      await load()
      onChanged()
      setPicking(false)
      setNote(`${person.firstName} can edit stops now.`)
    } catch {
      setFailed("that didn’t save. try again.")
    }
    setBusy("")
  }

  const send = async () => {
    const to = email.trim()
    if (!to || busy) return
    setBusy("email")
    setFailed("")
    setNote("")
    const answer = await inviteCohost(tripId, to)
    if (answer.ok) {
      await load()
      setEmail("")
      setPicking(false)
      setNote(answer.sent ? `we emailed ${to} the plan’s link.` : `${to} is a co-host once they sign in, but our email didn’t send. send them the plan’s link yourself.`)
    } else {
      setFailed(cohostEmailText(answer.problem))
    }
    setBusy("")
  }

  return (
    <div data-cohosts className="flex flex-col gap-1.5 border-t-[1.5px] border-brand-line pt-3">
      <h3 className="font-display text-base font-bold leading-6">{COHOST_COPY.heading}</h3>
      <p className="text-[13px] leading-[18px] text-brand-muted">{COHOST_COPY.line}</p>
      {(list.cohosts.length > 0 || list.waiting.length > 0) && (
        <ul className="flex flex-col" aria-label="co-hosts">
          {list.cohosts.map((person) => (
            <li key={person.userId} className={ROW}>
              <Name person={person} />
              <RemoveButton
                what={`${person.firstName} as a co-host`}
                onRemove={async () => {
                  await removeCohost(tripId, person.userId)
                  setNote(`${person.firstName} can’t edit any more. the stops they added stay.`)
                  await load()
                  onChanged()
                }}
              />
            </li>
          ))}
          {list.waiting.map((invite) => (
            <li key={invite.id} className={ROW}>
              <span className="flex min-w-0 flex-col text-sm">
                <span className="as-typed min-w-0 break-words font-semibold [overflow-wrap:anywhere]">{invite.email}</span>
                <span className="text-[13px] text-brand-muted">{COHOST_COPY.waiting}</span>
              </span>
              <RemoveButton
                what={`${invite.email} as a co-host`}
                onRemove={async () => {
                  await cancelCohostInvite(invite.id)
                  setNote("")
                  await load()
                }}
              />
            </li>
          ))}
        </ul>
      )}
      {!picking ? (
        <button
          type="button"
          className={`${EXTRAS_PILL} w-full`}
          onClick={() => {
            setPicking(true)
            setNote("")
            setFailed("")
          }}
        >
          {COHOST_COPY.add}
        </button>
      ) : (
        <div className="flex flex-col gap-2.5 rounded-[18px] border-[1.5px] border-brand-ink p-3">
          {list.people.length > 0 ? (
            <ul className="flex flex-col" aria-label="people on the plan">
              {list.people.map((person) => (
                <li key={person.userId} className={ROW}>
                  <Name person={person} />
                  <button type="button" disabled={busy !== ""} aria-label={`make ${person.firstName} a co-host`} onClick={() => pick(person)} className={EXTRAS_PILL}>
                    make co-host
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            list.cohosts.length === 0 && <p className="text-[13px] leading-[18px]">{COHOST_COPY.noPeople}</p>
          )}
          <form
            className="flex flex-col gap-2"
            noValidate
            onSubmit={(e) => {
              e.preventDefault()
              send()
            }}
          >
            <label htmlFor="cohost-email" className="text-[13px] leading-[18px] text-brand-muted">
              {COHOST_COPY.emailLine}
            </label>
            <input
              id="cohost-email"
              type="email"
              inputMode="email"
              autoComplete="off"
              autoCapitalize="none"
              placeholder="their email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={`${EXTRAS_FIELD} normal-case placeholder:lowercase`}
            />
            <div className="flex flex-wrap gap-2">
              <button type="submit" disabled={!email.trim() || busy !== ""} className={`${EXTRAS_PILL} flex-1`}>
                {busy === "email" ? "sending…" : "send"}
              </button>
              <button type="button" onClick={() => setPicking(false)} className={`${EXTRAS_PILL} flex-1`}>
                close
              </button>
            </div>
          </form>
        </div>
      )}
      <span role="status" className={failed ? EXTRAS_ERROR : note ? "as-typed text-[13px] font-semibold leading-[18px]" : "sr-only"}>
        {failed || note}
      </span>
    </div>
  )
}
