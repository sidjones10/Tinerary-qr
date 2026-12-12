"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { createClient } from "@/lib/supabase/client"
import {
  getGuestFirstName,
  getGuestToken,
  rememberGuestFirstName,
  TOO_MANY_ANSWERS,
  TOO_MANY_ANSWERS_CODE,
  validateFirstName,
} from "@/lib/guest-identity"
import type { TripAnswer, WhosInRow } from "@/lib/trip-page"

const ACCOUNT_STATUS: Record<TripAnswer, string> = { going: "accepted", maybe: "tentative", no: "declined" }

export interface TripRsvp {
  /** Everyone's answers. Null until the first read comes back. */
  rows: WhosInRow[] | null
  /** The answer tapped or saved. */
  choice: TripAnswer | null
  /** True once the answer is saved. */
  done: boolean
  /** The first name typed (guests) or read back (everyone). */
  name: string
  /** Guests are asked for a first name after they tap an answer. */
  asksName: boolean
  sending: boolean
  error: string
  pick: (answer: TripAnswer) => void
  setName: (name: string) => void
  send: () => void
  change: () => void
  /** Read everyone's answers again, after the organiser removes one. */
  reload: () => void
}

/**
 * "are you in?" for both kinds of person: a guest answers with a first name
 * kept against this device; someone signed in answers as themselves.
 */
export function useTripRsvp({
  tripId,
  signedIn,
  enabled,
  initialAnswer = null,
  shareToken = null,
}: {
  tripId: string
  signedIn: boolean
  /** Off while the trip itself is still loading. */
  enabled: boolean
  /** An answer carried in the address (?rsvp=accept from an email). */
  initialAnswer?: TripAnswer | null
  /** Story 91: the plan's share link code this device holds. Answering needs it. */
  shareToken?: string | null
}): TripRsvp {
  const [rows, setRows] = useState<WhosInRow[] | null>(null)
  const [choice, setChoice] = useState<TripAnswer | null>(null)
  const [done, setDone] = useState(false)
  const [name, setName] = useState("")
  const [sending, setSending] = useState(false)
  const [error, setError] = useState("")
  const usedInitial = useRef(false)

  const load = useCallback(async (): Promise<WhosInRow | null> => {
    const { data } = await createClient().rpc("trip_whos_in", {
      p_itinerary_id: tripId,
      p_guest_token: signedIn ? null : getGuestToken(),
      p_share_token: shareToken,
    })
    const list = (Array.isArray(data) ? data : []) as WhosInRow[]
    setRows(list)
    return list.find((r) => r.is_you) ?? null
  }, [tripId, signedIn, shareToken])

  const save = useCallback(
    async (answer: TripAnswer, firstName: string) => {
      setError("")
      setSending(true)
      let failed = ""
      try {
        if (signedIn) {
          // The same call the app already makes for a signed-in answer.
          const { data, error: rpcError } = await createClient().rpc("rsvp_to_event", {
            p_itinerary_id: tripId,
            p_response: ACCOUNT_STATUS[answer],
            p_note: null,
            p_guest_count: 1,
            p_share_token: shareToken,
          })
          if (rpcError) failed = "that didn’t save. check your connection and try again."
          else if (!data?.success)
            failed =
              data?.error === "Open the link you were sent"
                ? "open the link you were sent to answer."
                : "this one isn’t taking answers right now."
        } else {
          const token = getGuestToken()
          if (!token) {
            failed = "your browser is blocking storage, so we can’t save an answer on this device."
          } else {
            const { error: rpcError } = await createClient().rpc("guest_rsvp_respond", {
              p_itinerary_id: tripId,
              p_guest_token: token,
              p_first_name: firstName,
              p_response: answer,
              p_share_token: shareToken,
            })
            if (rpcError) {
              failed =
                rpcError.code === TOO_MANY_ANSWERS_CODE
                  ? TOO_MANY_ANSWERS
                  : rpcError.code === "42501"
                    ? "this one isn’t taking answers right now."
                    : "that didn’t save. check your connection and try again."
            } else {
              rememberGuestFirstName(firstName)
            }
          }
        }
      } catch {
        failed = "that didn’t save. check your connection and try again."
      }

      if (failed) {
        setSending(false)
        setError(failed)
        return
      }
      const mine = await load()
      if (mine?.first_name) setName(mine.first_name)
      setChoice(answer)
      setDone(true)
      setSending(false)
    },
    [load, signedIn, tripId, shareToken],
  )

  // Read everyone's answers, and this person's own if they gave one before.
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    load().then((mine) => {
      if (cancelled) return
      if (!signedIn && !mine) setName(getGuestFirstName())
      if (mine) {
        setChoice(mine.response)
        setDone(true)
        if (mine.first_name) setName(mine.first_name)
      }
      if (initialAnswer && !usedInitial.current) {
        usedInitial.current = true
        if (mine?.response === initialAnswer) return
        if (signedIn) {
          void save(initialAnswer, "")
        } else {
          setChoice(initialAnswer)
          setDone(false)
        }
      }
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, tripId, signedIn])

  const pick = (answer: TripAnswer) => {
    if (sending) return
    setError("")
    setChoice(answer)
    setDone(false)
    if (signedIn) void save(answer, "")
  }

  const send = () => {
    if (sending || !choice) return
    if (signedIn) {
      void save(choice, "")
      return
    }
    const checked = validateFirstName(name)
    if ("error" in checked) {
      setError(checked.error.toLowerCase())
      return
    }
    setName(checked.name)
    void save(choice, checked.name)
  }

  return {
    rows,
    choice,
    done,
    name,
    asksName: !signedIn && !done && !!choice,
    sending,
    error,
    pick,
    setName: (value: string) => {
      setName(value)
      if (error) setError("")
    },
    send,
    change: () => {
      setError("")
      setDone(false)
    },
    reload: () => void load(),
  }
}
