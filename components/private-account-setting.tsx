"use client"

import { useEffect, useState } from "react"
import { Loader2 } from "lucide-react"
import { Switch } from "@/components/ui/switch"
import { useAuth } from "@/providers/auth-provider"
import {
  PRIVATE_ACCOUNT_DETAIL,
  PRIVATE_ACCOUNT_FAILED,
  PRIVATE_ACCOUNT_LABEL,
  fetchPrivateAccount,
  fetchPublicPlans,
  privateAccountAnswers,
  privateAccountQuestion,
  savePrivateAccount,
  type PublicPlans,
} from "@/lib/private-account"

/**
 * Story 62: "private account", off by default. Saves on its own. Switching it
 * on asks what to do with plans already on discover, and changes none of them
 * unless the owner says so.
 */
export function PrivateAccountSetting() {
  const { user } = useAuth()
  const [on, setOn] = useState<boolean | null>(null)
  const [asking, setAsking] = useState<PublicPlans | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState("")

  useEffect(() => {
    if (!user) return
    let live = true
    fetchPrivateAccount(user.id).then((value) => live && setOn(value))
    return () => {
      live = false
    }
  }, [user])

  const save = async (next: boolean, makePlansPrivate = false) => {
    setBusy(true)
    setNote("")
    try {
      const changed = await savePrivateAccount(next, makePlansPrivate)
      setOn(next)
      setAsking(null)
      setNote(
        next
          ? changed > 0
            ? `saved. ${changed === 1 ? "1 plan is" : `${changed} plans are`} private now.`
            : "saved. new trips and events start private."
          : "saved. new trips and events start public.",
      )
    } catch {
      setNote(PRIVATE_ACCOUNT_FAILED)
    } finally {
      setBusy(false)
    }
  }

  const toggle = async (next: boolean) => {
    if (!user || busy) return
    if (!next) return save(false)
    setBusy(true)
    setNote("")
    try {
      const plans = await fetchPublicPlans(user.id)
      setBusy(false)
      if (plans.trips + plans.events > 0) {
        setAsking(plans)
        return
      }
      await save(true)
    } catch {
      setBusy(false)
      setNote(PRIVATE_ACCOUNT_FAILED)
    }
  }

  if (!user) return null
  const answers = asking ? privateAccountAnswers(asking) : null

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p id="private-account-label" className="font-medium">
            {PRIVATE_ACCOUNT_LABEL}
          </p>
          <p id="private-account-detail" className="text-sm text-muted-foreground">
            {PRIVATE_ACCOUNT_DETAIL}
          </p>
        </div>
        {busy ? <Loader2 className="h-4 w-4 flex-none animate-spin" aria-hidden="true" /> : null}
        <Switch
          aria-labelledby="private-account-label"
          aria-describedby="private-account-detail"
          checked={on === true}
          disabled={on === null || busy}
          onCheckedChange={(next) => void toggle(next)}
        />
      </div>
      {asking && answers && (
        <div role="alertdialog" aria-labelledby="private-account-question" className="flex flex-col gap-2.5 rounded-[18px] border-2 border-brand-ink bg-white p-3.5">
          <p id="private-account-question" className="font-display text-lg font-bold leading-6">
            {privateAccountQuestion(asking)}
          </p>
          <p className="text-sm leading-5 text-muted-foreground">a link you already shared works either way.</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              autoFocus
              disabled={busy}
              onClick={() => void save(true, true)}
              className="min-h-[44px] rounded-full border-2 border-brand-ink bg-brand px-4 text-sm font-bold text-brand-ink disabled:opacity-60"
            >
              {answers.yes}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void save(true, false)}
              className="min-h-[44px] rounded-full border-2 border-brand-ink bg-white px-4 text-sm font-bold text-brand-ink disabled:opacity-60"
            >
              {answers.no}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setAsking(null)}
              className="min-h-[44px] rounded-full px-4 text-sm font-semibold text-brand-ink underline underline-offset-[3px]"
            >
              cancel
            </button>
          </div>
        </div>
      )}
      <p role="status" className="min-h-[20px] text-sm font-semibold">
        {note}
      </p>
    </div>
  )
}
