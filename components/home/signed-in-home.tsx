"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { ArrowRight, Check, ChevronDown, CircleHelp, Compass, Copy, Link2, MapPin, Plus, Trash2, X } from "lucide-react"
import { AddPeopleSheet } from "@/components/add-people-sheet"
import { DeleteSheet } from "@/components/delete-sheet"
import { DeleteTrip } from "@/components/delete-trip"
import { StartLink } from "@/components/start/start-link"
import { GroupChatButton } from "@/components/group-chat-button"
import { HomeFeed } from "@/components/home/home-feed"
import { SittingCard } from "@/components/home/sitting-card"
import { countShare, logGrowthEvent } from "@/lib/growth"
import { groupChatPlans } from "@/lib/group-chat"
import {
  countdown,
  isDated,
  needsAnswer,
  HOME_COPY,
  homeSections,
  planMeta,
  planTag,
  restCountText,
  welcomeLine,
  whosIn,
  type HomeDraft,
  type HomeKind,
  type HomePlan,
} from "@/lib/home"
import { answerInvitation, deleteHomeDraft, fetchHomeDrafts, fetchHomeName, fetchHomePlans } from "@/lib/home-data"
import { fetchSittingPlan, type SittingPlan } from "@/lib/sitting-plan"
import { draftHref } from "@/lib/start-flow"
import { fetchShareToken, useShareToken } from "@/lib/share-link"
import { useClosed } from "@/lib/open-by-link"
import { publicOrigin, tripPath, tripShareUrl } from "@/lib/trip-link"
import { DELETED_LINE, deleteDraftAsk, takeFlash } from "@/lib/trip-delete"
import type { TripAnswer } from "@/lib/trip-page"
import { cn } from "@/lib/utils"

const PILL =
  "inline-flex h-11 min-w-0 items-center justify-center gap-1.5 rounded-full border-2 border-brand-ink text-sm font-semibold text-brand-ink"
const SECTION_TITLE = "font-display text-[22px] font-bold leading-7"
const SIDE_NOTE = "text-[13px] font-semibold text-brand-muted"
/**
 * A sideways row on a phone, a plain stack from desktop width. `relative` keeps
 * everything inside it (the hidden screen-reader lines too) clipped by the row:
 * without it, those lines in the cards scrolled out of view stuck out past the
 * screen and Chrome laid the whole page out wider than the phone (story 108).
 */
const RAIL = "relative m-0 flex list-none gap-3 overflow-x-auto pb-1.5 pl-0.5 pr-1.5 pt-0.5 lg:flex-col lg:overflow-visible"
const STACK = "m-0 flex list-none flex-col gap-3 pb-1.5 pl-0.5 pr-1.5 pt-0.5"

const ANSWERS: { value: TripAnswer; label: string; icon: typeof Check }[] = [
  { value: "going", label: "i’m in", icon: Check },
  { value: "maybe", label: "maybe", icon: CircleHelp },
  { value: "no", label: "can’t", icon: X },
]

function KindIcon({ kind, className }: { kind: HomeKind; className?: string }) {
  const Icon = kind === "trip" ? Compass : MapPin
  return <Icon className={cn("h-[15px] w-[15px]", className)} strokeWidth={2.5} aria-hidden="true" />
}

function KindChip({ kind, suffix }: { kind: HomeKind; suffix?: string }) {
  return (
    <span className="inline-flex h-7 flex-none items-center gap-[5px] rounded-full border-2 border-brand-ink bg-white pl-2 pr-[11px] text-[13px] font-bold">
      <KindIcon kind={kind} />
      {kind}
      {suffix ? ` ${suffix}` : ""}
    </span>
  )
}

function Spinner() {
  return (
    <span
      aria-hidden="true"
      className="h-[18px] w-[18px] flex-none animate-spin rounded-full border-[3px] border-brand-ink border-r-transparent motion-reduce:animate-none"
    />
  )
}

/** The faces, who is in, the answer buttons on an invitation, then "open", "copy link" and, for the owner, "delete". */
function PlanActions({
  plan,
  answer,
  sending,
  error,
  onAnswer,
  onDeleted,
}: {
  plan: HomePlan
  answer: TripAnswer | null
  sending: boolean
  error: string
  onAnswer: (answer: TripAnswer) => void
  onDeleted: () => void
}) {
  const [copied, setCopied] = useState<"idle" | "copied" | "failed">("idle")
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), [])

  const who = whosIn(plan, answer)
  // A co-host isn't asked "are you in?": taking up the invite put them in. A maybe or a can't can still be changed.
  const invited = !plan.isOwner && !(plan.cohost && (plan.myAnswer === null || plan.myAnswer === "going"))
  // An invitation shows its link once answered, and only when the link opens for other people.
  const canCopy = plan.isOwner || ((answer !== null || plan.cohost) && plan.isPublic)
  // A copy nobody else can open yet: its owner is asked before the link shows.
  // The sheet stays for this visit, so it can show the link after they say yes.
  const closed = useClosed(plan.id, plan.isPublic)
  const [startedClosed] = useState(closed)
  const asksFirst = plan.isOwner && (closed || startedClosed)
  // Their own plan, or one they were sent: the link asks friends "are you in?".
  const token = useShareToken(plan.id, canCopy)
  const shown = () => tripShareUrl({ ...plan, shareToken: token }, publicOrigin())
  const url = async () => tripShareUrl({ ...plan, shareToken: token ?? (await fetchShareToken(plan.id)) }, publicOrigin())

  const copy = async () => {
    logGrowthEvent("share_tapped", plan.id)
    countShare(plan.id)
    let ok = true
    try {
      await navigator.clipboard.writeText(await url())
    } catch {
      ok = false
    }
    setCopied(ok ? "copied" : "failed")
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setCopied("idle"), 4000)
  }

  return (
    <>
      <div className="flex items-center gap-2">
        {who.faces.length > 0 && (
          <span aria-hidden="true" className="inline-flex flex-none pl-2">
            {who.faces.map((face, i) => (
              <span
                key={i}
                className="-ml-2 inline-flex h-7 w-7 items-center justify-center rounded-full border-2 border-brand-ink bg-brand-soft font-display text-[13px] font-bold"
              >
                {face}
              </span>
            ))}
          </span>
        )}
        <span className="min-w-0 text-[13px] font-semibold leading-[18px]">{who.text}</span>
      </div>

      {invited && (
        <div role="group" aria-label={`are you in for ${plan.title}?`} className="flex flex-col gap-1.5">
          <span className="text-[13px] font-semibold leading-[18px]">are you in?</span>
          <div className="grid grid-cols-3 gap-1.5">
            {ANSWERS.map(({ value, label, icon: Icon }) => (
              <button
                key={value}
                type="button"
                aria-pressed={answer === value}
                disabled={sending}
                onClick={() => onAnswer(value)}
                className={cn(PILL, "px-0", answer === value ? "bg-brand" : "bg-white hover:bg-brand-tint", sending && "opacity-70")}
              >
                <Icon className="h-[15px] w-[15px] flex-none" strokeWidth={2.5} aria-hidden="true" />
                <span className="truncate">{label}</span>
              </button>
            ))}
          </div>
          <span role="status" className={error ? "text-[13px] font-semibold leading-[18px] text-primary" : "sr-only"}>
            {error || (sending ? "saving your answer" : answer === "no" ? "saved. you’re out of this one." : answer ? "saved." : "")}
          </span>
        </div>
      )}

      <div className="mt-auto flex gap-2">
        <Link href={tripPath(plan)} className={cn(PILL, "flex-1 bg-white hover:bg-brand-tint")}>
          <ArrowRight className="h-[15px] w-[15px]" strokeWidth={2.5} aria-hidden="true" />
          open
        </Link>
        {asksFirst && (
          <AddPeopleSheet
            trip={{ id: plan.id, slug: plan.slug, title: plan.title, start_date: plan.startDate, end_date: plan.endDate, date_tbd: plan.dateTbd, location: plan.location, is_public: plan.isPublic }}
            className={cn(PILL, "flex-[1.3] whitespace-nowrap bg-white px-0 hover:bg-brand-tint")}
          >
            <Link2 className="h-[15px] w-[15px]" strokeWidth={2.5} aria-hidden="true" />
            copy link
          </AddPeopleSheet>
        )}
        {canCopy && !asksFirst && (
          <button type="button" onClick={copy} className={cn(PILL, "flex-[1.3] whitespace-nowrap bg-white px-0 hover:bg-brand-tint")}>
            {copied === "copied" ? (
              <Check className="h-[15px] w-[15px]" strokeWidth={3} aria-hidden="true" />
            ) : (
              <Link2 className="h-[15px] w-[15px]" strokeWidth={2.5} aria-hidden="true" />
            )}
            {copied === "copied" ? "copied" : "copy link"}
          </button>
        )}
        {plan.isOwner && <DeleteTrip id={plan.id} title={plan.title} kind={plan.kind} variant="text" onDeleted={onDeleted} />}
      </div>
      {canCopy && (
        <span role="status" className={copied === "failed" ? "break-all text-[13px] text-primary" : "sr-only"}>
          {copied === "copied" && "link copied. go paste it."}
          {copied === "failed" && `couldn’t copy. the link is ${shown()}`}
        </span>
      )}
    </>
  )
}

function PlanCard(props: Parameters<typeof PlanActions>[0] & { className?: string }) {
  const { plan, className } = props
  const tag = planTag(plan)
  return (
    <li
      className={cn(
        "flex min-w-0 flex-col gap-2.5 rounded-3xl border-2 border-brand-ink bg-white p-4 shadow-[4px_4px_0_var(--brand-ink)]",
        className,
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <KindChip kind={plan.kind} />
        {tag && (
          <span className="inline-flex h-7 min-w-0 items-center rounded-full bg-brand-soft px-[11px] text-[13px] font-semibold">
            <span className="truncate">{tag}</span>
          </span>
        )}
      </div>
      <div className="flex flex-col gap-0.5">
        {/* With no date, the line under the title already says "no date yet". */}
        {isDated(plan) && <p className="text-[13px] font-bold leading-[18px]">{countdown(plan)}</p>}
        <h3 className="break-words font-display text-xl font-bold leading-6">{plan.title}</h3>
        <p className="text-sm leading-5 text-brand-muted">{planMeta(plan)}</p>
      </div>
      <PlanActions {...props} />
    </li>
  )
}

function DraftCard({
  draft,
  asking,
  deleting,
  error,
  onAsk,
  onKeep,
  onDelete,
  className,
}: {
  draft: HomeDraft
  asking: boolean
  deleting: boolean
  error: string
  onAsk: () => void
  onKeep: () => void
  onDelete: () => void
  className?: string
}) {
  return (
    <li className={cn("flex min-w-0 flex-col gap-3 rounded-[18px] border-[1.5px] border-brand-line bg-white px-4 pb-4 pt-3.5", className)}>
      <div className="flex flex-col items-start gap-1.5">
        <KindChip kind={draft.kind} suffix="draft" />
        <h3 className="break-words font-display text-xl font-bold leading-6">{draft.title}</h3>
        <p className="text-sm leading-5 text-brand-muted">
          {draft.edited} · {draft.stops}
        </p>
      </div>
      <div className="mt-auto flex gap-1">
          <Link href={draftHref(draft.id)} className={cn(PILL, "flex-1 bg-white hover:bg-brand-tint")}>
            <ArrowRight className="h-[15px] w-[15px]" strokeWidth={2.5} aria-hidden="true" />
            keep going
          </Link>
          <button
            type="button"
            onClick={onAsk}
            aria-label={`delete ${draft.title}`}
            className="inline-flex h-11 flex-none items-center gap-1.5 px-2 text-sm font-semibold underline underline-offset-[3px]"
          >
            <Trash2 className="h-[15px] w-[15px]" strokeWidth={2.5} aria-hidden="true" />
          delete
        </button>
      </div>
      {asking && <DeleteSheet ask={deleteDraftAsk(draft.title)} deleting={deleting} error={error} onDelete={onDelete} onKeep={onKeep} />}
    </li>
  )
}

const HERO_CARD =
  "mt-1.5 flex max-w-[520px] flex-col gap-2.5 rounded-[18px] border-2 border-brand-ink bg-white p-3 text-brand-ink shadow-[4px_4px_0_var(--brand-ink)]"
const HERO_TITLE = "break-words font-display text-4xl font-bold leading-[38px] tracking-[-0.02em]"

/**
 * The signed-in home: what is next up, drafts, the rest of what is coming
 * up, what is past, and something to steal next. "start something" lives in
 * the site header above this.
 */
export function SignedInHome({ userId }: { userId: string }) {
  const [plans, setPlans] = useState<HomePlan[] | null>(null)
  const [drafts, setDrafts] = useState<HomeDraft[] | null>(null)
  // Story 117: the one plan left sitting longest, if there is one.
  const [sitting, setSitting] = useState<SittingPlan | null>(null)
  const [name, setName] = useState("")
  const [failed, setFailed] = useState(false)
  const [answers, setAnswers] = useState<Record<string, TripAnswer>>({})
  const [answerErrors, setAnswerErrors] = useState<Record<string, string>>({})
  const [sendingId, setSendingId] = useState<string | null>(null)
  const [askingId, setAskingId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<{ id: string; text: string } | null>(null)
  // "deleted." once, after a trip, event or draft has been deleted here or on another screen.
  const [flash, setFlash] = useState("")
  useEffect(() => {
    const text = takeFlash()
    if (text) setFlash(text)
  }, [])
  const [pastOpen, setPastOpen] = useState(false)

  const load = useCallback(() => {
    let cancelled = false
    setPlans(null)
    setDrafts(null)
    setFailed(false)
    // What is next up shows as soon as it is known; it does not wait for drafts.
    fetchHomePlans(userId)
      .then((p) => !cancelled && setPlans(p))
      .catch(() => {
        if (cancelled) return
        setFailed(true)
        setPlans([])
        setDrafts([])
      })
    fetchHomeDrafts(userId)
      .catch(() => [] as HomeDraft[])
      .then((d) => !cancelled && setDrafts((now) => now ?? d))
    fetchSittingPlan().then((s) => !cancelled && setSitting(s))
    fetchHomeName(userId)
      .then((n) => !cancelled && setName(n))
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [userId])

  useEffect(() => load(), [load])

  const answer = async (plan: HomePlan, value: TripAnswer) => {
    const current = answers[plan.id] ?? plan.myAnswer
    if (sendingId || current === value) return
    setSendingId(plan.id)
    setAnswerErrors((e) => ({ ...e, [plan.id]: "" }))
    setAnswers((a) => ({ ...a, [plan.id]: value }))
    const problem = await answerInvitation(plan.id, value)
    if (problem) {
      // Put the buttons back as they were.
      setAnswers((a) => {
        const next = { ...a }
        if (current) next[plan.id] = current
        else delete next[plan.id]
        return next
      })
      setAnswerErrors((e) => ({ ...e, [plan.id]: problem }))
    }
    setSendingId(null)
  }

  const removeDraft = async (id: string) => {
    setDeletingId(id)
    setDeleteError(null)
    try {
      await deleteHomeDraft(userId, id)
      setDrafts((list) => (list ?? []).filter((d) => d.id !== id))
      setAskingId(null)
      setFlash(DELETED_LINE)
    } catch {
      setDeleteError({ id, text: HOME_COPY.deleteFailed })
    }
    setDeletingId(null)
  }

  const loading = plans === null || drafts === null
  const sections = homeSections(plans ?? [])
  const { nextUp, cohosting, unanswered, answered, undated, past } = sections
  const allDrafts = drafts ?? []
  const isNew = !loading && !failed && !nextUp && cohosting.length === 0 && undated.length === 0 && allDrafts.length === 0 && past.length === 0
  // The card waits for the lists, so nothing is pushed down after it can be read.
  const showSitting = !loading && !failed && sitting !== null
  // A draft on the card is not listed a second time under "drafts".
  const draftList = showSitting && sitting.source === "draft" ? allDrafts.filter((d) => d.id !== sitting.id) : allDrafts
  const onlyDraftIsSitting = allDrafts.length > 0 && draftList.length === 0
  const someUndated = [...undated, ...cohosting].some((plan) => !isDated(plan))
  const undatedWaiting = undated.filter(needsAnswer).length
  const restCount = restCountText(
    unanswered.length + undatedWaiting,
    // "2 more" only makes sense beside something that is next up.
    nextUp ? answered.length + undated.length - undatedWaiting : 0,
  )

  const actions = (plan: HomePlan) => ({
    plan,
    answer: answers[plan.id] ?? plan.myAnswer,
    sending: sendingId === plan.id,
    error: answerErrors[plan.id] ?? "",
    onAnswer: (value: TripAnswer) => void answer(plan, value),
    onDeleted: () => {
      setPlans((list) => (list ?? []).filter((p) => p.id !== plan.id))
      setSitting((s) => (s?.id === plan.id ? null : s))
      setFlash(DELETED_LINE)
    },
  })
  const tile = (count: number) => (count > 1 ? "w-[min(78vw,300px)] flex-none lg:w-auto" : "w-full")

  return (
    <div className="brand-page min-h-screen">
      <div className="bg-brand rounded-b-[28px] px-[max(20px,5%)] pb-6 pt-5">
        <div className="mx-auto flex max-w-[1040px] flex-col gap-2.5">
          {plans === null ? (
            <div aria-hidden="true" className="flex animate-pulse flex-col gap-2.5 motion-reduce:animate-none">
              <span className="h-[26px] w-[150px] rounded-full bg-white/60" />
              <span className="h-9 w-[260px] max-w-full rounded-[10px] bg-white/60" />
              <span className="h-4 w-[200px] rounded-lg bg-white/60" />
              <span className="mt-1.5 h-[110px] max-w-[520px] rounded-[18px] bg-white/60" />
            </div>
          ) : nextUp ? (
            <>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] font-semibold">
                <span className="inline-flex h-[26px] items-center rounded-full bg-brand-ink px-3 font-bold text-white">next up</span>
                <span>{countdown(nextUp)}</span>
                {planTag(nextUp) && <span>· {planTag(nextUp)}</span>}
              </div>
              <h1 className={HERO_TITLE}>{nextUp.title}</h1>
              <p className="flex flex-wrap items-center gap-x-1.5 text-[15px] font-semibold leading-[22px]">
                <KindIcon kind={nextUp.kind} />
                {nextUp.kind} · {planMeta(nextUp)}
              </p>
              <div className={HERO_CARD}>
                <PlanActions {...actions(nextUp)} />
              </div>
            </>
          ) : failed ? (
            <>
              <h1 className={HERO_TITLE}>{HOME_COPY.loadFailed}</h1>
              <div className={HERO_CARD}>
                <p className="text-sm leading-5 text-brand-muted">something went wrong on our side. nothing of yours is lost.</p>
                <button type="button" onClick={load} className={cn(PILL, "h-12 bg-white text-[15px] hover:bg-brand-tint")}>
                  try again
                </button>
              </div>
            </>
          ) : someUndated ? (
            <>
              <p className="text-sm font-semibold leading-5">{welcomeLine(name)}</p>
              <h1 className={HERO_TITLE}>{HOME_COPY.undatedTitle}</h1>
              <div className={cn(HERO_CARD, "p-3.5")}>
                <p className="text-sm leading-5 text-brand-muted">{HOME_COPY.undatedBody}</p>
              </div>
            </>
          ) : (
            <>
              <p className="text-sm font-semibold leading-5">{welcomeLine(name)}</p>
              <h1 className={HERO_TITLE}>{HOME_COPY.emptyTitle}</h1>
              <div className={cn(HERO_CARD, "p-3.5")}>
                <p className="text-sm leading-5 text-brand-muted">{HOME_COPY.emptyBody}</p>
                <StartLink className="bg-brand flex h-14 items-center justify-center gap-2 rounded-full border-2 border-brand-ink font-display text-lg font-bold">
                  <Plus className="h-5 w-5" strokeWidth={2.5} aria-hidden="true" />
                  start something
                </StartLink>
                <a href="#steal" className={cn(PILL, "h-12 bg-white text-[15px] hover:bg-brand-tint")}>
                  <Copy className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
                  or steal one below
                </a>
              </div>
            </>
          )}
          {/* Story 114: one button for home; the sheet asks which plan, or none. */}
          {plans !== null && !failed && (
            <GroupChatButton
              surface="home"
              pick
              plans={groupChatPlans(plans.map((p) => ({ ...p, myAnswer: answers[p.id] ?? p.myAnswer }))).map((p) => ({
                id: p.id,
                slug: p.slug,
                title: p.title,
                madeIt: p.isOwner,
                isPublic: p.isPublic,
              }))}
              className={cn(PILL, "mt-1 h-auto min-h-[52px] w-full max-w-[520px] bg-white px-4 text-[15px] hover:bg-brand-tint")}
            />
          )}
        </div>
      </div>

      <main className="px-[max(20px,5%)] pb-10 pt-[22px]">
        <p
          role="status"
          className={
            flash
              ? "mx-auto mb-5 flex max-w-[1040px] items-center gap-2 rounded-2xl border-2 border-brand-ink bg-white px-4 py-3 text-[15px] font-semibold"
              : "sr-only"
          }
        >
          {flash && <Check className="h-4 w-4 flex-none" strokeWidth={3} aria-hidden="true" />}
          {flash}
        </p>
        {showSitting && (
          <SittingCard
            plan={sitting}
            userId={userId}
            onDeleted={() => {
              setDrafts((list) => (list ?? []).filter((d) => d.id !== sitting.id))
              setPlans((list) => (list ?? []).filter((p) => p.id !== sitting.id))
              setSitting(null)
              setFlash(DELETED_LINE)
            }}
          />
        )}
        <div className="mx-auto flex max-w-[1040px] flex-col gap-x-10 gap-y-7 lg:flex-row lg:items-start">
          <div className="flex min-w-0 flex-col gap-7 empty:hidden lg:w-[320px] lg:flex-none">
            {loading && (
              <div className="flex flex-col gap-3.5">
                <p role="status" className="flex items-center gap-2.5 text-[15px] font-semibold">
                  <Spinner />
                  {HOME_COPY.loadingMine}
                </p>
                <div aria-hidden="true" className="flex gap-3 overflow-hidden lg:flex-col">
                  <span className="brand-skeleton h-44 w-[78%] flex-none rounded-[18px] lg:w-full" />
                  <span className="brand-skeleton h-44 w-[78%] flex-none rounded-[18px] lg:hidden" />
                </div>
                <div aria-hidden="true" className="flex gap-3 overflow-hidden lg:flex-col">
                  <span className="brand-skeleton h-64 w-[78%] flex-none rounded-3xl lg:w-full" />
                  <span className="brand-skeleton h-64 w-[78%] flex-none rounded-3xl lg:hidden" />
                </div>
              </div>
            )}

            {isNew && (
              <div className="flex flex-col gap-1 rounded-[18px] border-[1.5px] border-dashed border-[color:var(--brand-field)] px-5 py-[18px]">
                <p className="font-display text-lg font-bold leading-6">{HOME_COPY.middleTitle}</p>
                <p className="text-sm leading-5 text-brand-muted">{HOME_COPY.middleBody}</p>
              </div>
            )}

            {!loading && !isNew && !failed && !onlyDraftIsSitting && (
              <section aria-labelledby="home-drafts" className="flex flex-col gap-3">
                <div className="flex items-baseline justify-between gap-3">
                  <h2 id="home-drafts" className={SECTION_TITLE}>
                    drafts
                  </h2>
                  {draftList.length > 0 && (
                    <span className={SIDE_NOTE}>
                      {draftList.length} {draftList.length === 1 ? "draft" : "drafts"}
                    </span>
                  )}
                </div>
                {draftList.length > 0 ? (
                  <ul className={RAIL}>
                    {draftList.map((draft) => (
                      <DraftCard
                        key={draft.id}
                        draft={draft}
                        asking={askingId === draft.id}
                        deleting={deletingId === draft.id}
                        error={deleteError?.id === draft.id ? deleteError.text : ""}
                        onAsk={() => {
                          setDeleteError(null)
                          setAskingId(draft.id)
                        }}
                        onKeep={() => setAskingId(null)}
                        onDelete={() => void removeDraft(draft.id)}
                        className={tile(draftList.length)}
                      />
                    ))}
                  </ul>
                ) : (
                  <div className="flex flex-col gap-1 rounded-[18px] border-[1.5px] border-dashed border-[color:var(--brand-field)] px-5 py-[18px]">
                    <p className="font-display text-lg font-bold leading-6">{HOME_COPY.noDraftsTitle}</p>
                    <p className="text-sm leading-5 text-brand-muted">{HOME_COPY.noDraftsBody}</p>
                  </div>
                )}
              </section>
            )}

            {!loading && cohosting.length > 0 && (
              <section aria-labelledby="home-cohosting" className="flex flex-col gap-3">
                <h2 id="home-cohosting" className={SECTION_TITLE}>
                  co-hosting
                </h2>
                <ul aria-labelledby="home-cohosting" className={RAIL}>
                  {cohosting.map((plan) => (
                    <PlanCard key={plan.id} {...actions(plan)} className={tile(cohosting.length)} />
                  ))}
                </ul>
              </section>
            )}

            {!loading && unanswered.length + answered.length + undated.length > 0 && (
              <section aria-labelledby="home-coming-up" className="flex flex-col gap-3">
                <div className="flex items-baseline justify-between gap-3">
                  <h2 id="home-coming-up" className={SECTION_TITLE}>
                    {nextUp ? "also coming up" : "coming up"}
                  </h2>
                  {restCount && <span className={SIDE_NOTE}>{restCount}</span>}
                </div>
                {/* Anything that still needs an answer is listed in full, never in the sideways row. */}
                {unanswered.length > 0 && (
                  <ul aria-label="needs your answer" className={STACK}>
                    {unanswered.map((plan) => (
                      <PlanCard key={plan.id} {...actions(plan)} className="w-full" />
                    ))}
                  </ul>
                )}
                {answered.length > 0 && (
                  <ul aria-label="coming up" className={RAIL}>
                    {answered.map((plan) => (
                      <PlanCard key={plan.id} {...actions(plan)} className={tile(answered.length)} />
                    ))}
                  </ul>
                )}
                {/* Things with no date sit below everything that has one. */}
                {undated.length > 0 && (
                  <>
                    <h3 id="home-no-date" className="pt-1 text-[13px] font-bold leading-[18px] text-brand-muted">
                      no date yet
                    </h3>
                    <ul aria-labelledby="home-no-date" className={undatedWaiting > 0 ? STACK : RAIL}>
                      {undated.map((plan) => (
                        <PlanCard
                          key={plan.id}
                          {...actions(plan)}
                          className={undatedWaiting > 0 ? "w-full" : tile(undated.length)}
                        />
                      ))}
                    </ul>
                  </>
                )}
              </section>
            )}

            {!loading && past.length > 0 && (
              <section aria-label="past" className="rounded-[18px] border-[1.5px] border-brand-line">
                <h2 className="m-0">
                  <button
                    type="button"
                    aria-expanded={pastOpen}
                    aria-controls="home-past"
                    onClick={() => setPastOpen((open) => !open)}
                    className="flex min-h-[48px] w-full items-center justify-between gap-3 rounded-[18px] px-4 text-left font-display text-base font-bold"
                  >
                    <span>past · {past.length}</span>
                    <span className="inline-flex items-center gap-1.5 font-sans text-sm font-semibold">
                      <ChevronDown
                        className={cn("h-4 w-4 transition-transform", pastOpen && "rotate-180")}
                        strokeWidth={2.5}
                        aria-hidden="true"
                      />
                      {pastOpen ? "hide" : "show"}
                    </span>
                  </button>
                </h2>
                {pastOpen && (
                  <ul id="home-past" className="m-0 flex list-none flex-col px-4 pb-2">
                    {past.map((plan) => (
                      <li key={plan.id} className="flex items-center gap-3 border-t-[1.5px] border-brand-line py-2">
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-display text-base font-bold leading-[22px]">{plan.title}</p>
                          <p className="truncate text-[13px] leading-[18px] text-brand-muted">
                            {plan.kind} · {planMeta(plan)}
                          </p>
                        </div>
                        <Link
                          href={tripPath(plan)}
                          aria-label={`open ${plan.title}`}
                          className={cn(PILL, "flex-none bg-white px-4 hover:bg-brand-tint")}
                        >
                          open
                          <ArrowRight className="h-[15px] w-[15px]" strokeWidth={2.5} aria-hidden="true" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
          </div>

          <HomeFeed userId={userId} className="min-w-0 lg:flex-1" />
        </div>
      </main>
    </div>
  )
}
