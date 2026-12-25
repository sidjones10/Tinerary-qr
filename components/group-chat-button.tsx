"use client"

import { useEffect, useId, useState } from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { Check, Copy, MessageCircle, Share } from "lucide-react"
import { copyText, FOCUS, OUTLINE, PRIMARY, SHEET, useCanShare } from "@/components/add-people-sheet"
import { OpenByLinkAsk } from "@/components/open-by-link-ask"
import { countShare, logGroupChatTap, logGrowthEvent } from "@/lib/growth"
import { GROUP_CHAT_LABEL, HOME_MESSAGE, groupChatMessage, isPhone, type GroupChatSurface } from "@/lib/group-chat"
import { useClosed } from "@/lib/open-by-link"
import { useShareToken } from "@/lib/share-link"
import { sharePass } from "@/lib/share-pass"
import { publicOrigin, tripShareUrl } from "@/lib/trip-link"

export interface GroupChatPlan {
  id: string
  slug?: string | null
  title: string
  /** They made it: the message says "ok i made the plan". */
  madeIt: boolean
  /** False when the owner turned answers off. */
  answersOpen?: boolean
  /** False when only the owner can open it: they are asked before the message shows. */
  isPublic?: boolean | null
}

const NO_PLAN = ""

/**
 * "send to the group chat": one tap copies a message with the plan's share
 * link and, on a phone, opens the phone's share sheet with it. The sheet
 * underneath holds the same message to change, copy again or share again.
 * Home passes `pick`, so the person can choose which plan, or none.
 */
export function GroupChatButton({
  surface,
  plans,
  pick = false,
  disabled = false,
  className,
}: {
  surface: GroupChatSurface
  /** On a plan's page, that plan. On home, the ones to choose from, the first one picked. */
  plans: GroupChatPlan[]
  pick?: boolean
  disabled?: boolean
  className: string
}) {
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<string | null>(null)
  const plan = plans.find((p) => p.id === (picked ?? plans[0]?.id)) ?? null

  const closed = useClosed(plan?.id, plan?.isPublic)

  // The link is ready before the tap: iOS refuses a copy after a wait.
  // Someone who opened the plan's share link passes on that same one (story 95).
  const [pass, setPass] = useState<string | null>(null)
  useEffect(() => setPass(plan ? sharePass(plan.id) : null), [plan, open])
  const fetched = useShareToken(plan?.id, !pass)
  const token = pass ?? fetched
  const waiting = !!plan && token === undefined
  const message = plan
    ? groupChatMessage({ url: tripShareUrl({ ...plan, shareToken: token }, publicOrigin()), madeIt: plan.madeIt, answersOpen: plan.answersOpen })
    : HOME_MESSAGE

  // What they typed, until they pick another plan or start again.
  const [edited, setEdited] = useState<string | null>(null)
  const text = edited ?? message
  const [copied, setCopied] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const canShare = useCanShare()
  const [phone, setPhone] = useState(false)
  useEffect(() => setPhone(isPhone(navigator.userAgent)), [])
  const boxId = useId()
  const pickId = useId()

  const copy = async (words: string) => {
    const ok = await copyText(words)
    setCopied(ok ? words : null)
    setFailed(!ok)
  }

  const share = async (words: string) => {
    try {
      // The link is in the words; a separate url would show it twice.
      await navigator.share({ text: words })
    } catch {
      // Closed without sharing. The message is still here and copied.
    }
  }

  const start = async () => {
    logGroupChatTap(surface, plan?.id ?? null)
    setEdited(null)
    if (closed) {
      // Its link opens for nobody yet, so nothing is copied until they say yes.
      setCopied(null)
      setFailed(false)
      setOpen(true)
      return
    }
    if (plan) {
      logGrowthEvent("share_tapped", plan.id)
      countShare(plan.id)
    }
    const copying = copy(message)
    setOpen(true)
    await copying
    // With plans to choose from, they choose first; "share" is right there.
    if (phone && canShare && !(pick && plans.length > 0)) await share(message)
  }

  const isCopied = copied === text
  const shareFirst = phone && canShare

  const copyButton = (
    <button key="copy" type="button" disabled={waiting || !text.trim()} onClick={() => void copy(text)} className={`${shareFirst ? OUTLINE : PRIMARY} disabled:opacity-60`}>
      {isCopied ? (
        <Check className="h-[18px] w-[18px] shrink-0" strokeWidth={3} aria-hidden="true" />
      ) : (
        <Copy className="h-[18px] w-[18px] shrink-0" strokeWidth={2.5} aria-hidden="true" />
      )}
      {isCopied ? "copied" : "copy message"}
    </button>
  )
  const shareButton = canShare && (
    <button key="share" type="button" disabled={waiting || !text.trim()} onClick={() => void share(text)} className={`${shareFirst ? PRIMARY : OUTLINE} disabled:opacity-60`}>
      <Share className="h-[18px] w-[18px] shrink-0" strokeWidth={2.5} aria-hidden="true" />
      share
    </button>
  )

  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <button
        type="button"
        aria-haspopup="dialog"
        disabled={disabled || waiting}
        aria-busy={disabled || waiting || undefined}
        onClick={() => void start()}
        className={`${className} disabled:opacity-60`}
      >
        <MessageCircle className="h-[18px] w-[18px] shrink-0" strokeWidth={2.5} aria-hidden="true" />
        {GROUP_CHAT_LABEL}
      </button>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <DialogPrimitive.Content aria-describedby={undefined} className={SHEET}>
          <div className="flex items-center justify-between gap-3">
            <DialogPrimitive.Title className="min-w-0 font-display text-2xl font-bold leading-7">{GROUP_CHAT_LABEL}</DialogPrimitive.Title>
            <DialogPrimitive.Close className={`inline-flex min-h-[44px] shrink-0 items-center pl-3 text-sm font-semibold underline underline-offset-[3px] ${FOCUS}`}>
              close
            </DialogPrimitive.Close>
          </div>
          {pick && plans.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={pickId} className="text-sm font-semibold leading-5">
                which plan?
              </label>
              <select
                id={pickId}
                value={plan?.id ?? NO_PLAN}
                onChange={(e) => {
                  setPicked(e.target.value)
                  setEdited(null)
                }}
                className={`min-h-[52px] w-full min-w-0 rounded-full border-2 border-brand-ink bg-white px-4 text-base normal-case text-brand-ink ${FOCUS}`}
              >
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
                <option value={NO_PLAN}>no plan, just tinerary</option>
              </select>
            </div>
          )}
          {closed && plan ? (
            <OpenByLinkAsk key={plan.id} tripId={plan.id} className={PRIMARY} />
          ) : (
            <>
              <div className="flex flex-col gap-1.5">
                <label htmlFor={boxId} className="text-sm font-semibold leading-5">
                  your message. change anything.
                </label>
                <textarea
                  id={boxId}
                  rows={5}
                  value={waiting ? "" : text}
                  disabled={waiting}
                  onChange={(e) => setEdited(e.target.value)}
                  className={`w-full resize-none rounded-[18px] border-2 border-brand-ink bg-white px-4 py-3 text-base leading-6 normal-case text-brand-ink [overflow-wrap:anywhere] ${FOCUS}`}
                />
              </div>
              {shareFirst ? (
                <>
                  {shareButton}
                  <div className="flex">{copyButton}</div>
                </>
              ) : (
                <>
                  {copyButton}
                  {shareButton && <div className="flex">{shareButton}</div>}
                </>
              )}
              <p role="status" className={`text-sm leading-5 ${failed ? "text-primary" : "text-brand-muted"}`}>
                {failed ? "couldn’t copy. press and hold the message to copy it." : isCopied ? "copied. paste it in the chat." : ""}
              </p>
            </>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
