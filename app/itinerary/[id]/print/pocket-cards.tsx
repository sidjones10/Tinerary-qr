"use client"

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { addressMap } from "@/lib/stop-address"
import { noteMap, shownNote } from "@/lib/stop-notes"
import { getGuestToken } from "@/lib/guest-identity"
import { sharePass } from "@/lib/share-pass"
import Link from "next/link"
import { useParams } from "next/navigation"
import { ArrowLeft, Printer } from "lucide-react"
import { OpenByLinkAsk } from "@/components/open-by-link-ask"
import { PocketSheet } from "@/components/pocket-cards/pocket-card"
import { createClient } from "@/lib/supabase/client"
import {
  buildCards,
  cardDays,
  defaultPaper,
  paginate,
  PAPERS,
  previewScale,
  summarySentence,
  TEMPLATES,
  type Paper,
  type PerPage,
  type PocketCard,
  type TemplateKey,
} from "@/lib/pocket-cards"
import { useClosed } from "@/lib/open-by-link"
import { tripPath } from "@/lib/trip-link"
import { isTripKind, tripNoun } from "@/lib/trip-type"

/**
 * The print screen: pick one of the three pocket cards, see the sheets as
 * they will come out of the printer, print. The cards are 88 x 125 mm, four
 * to a Letter or A4 sheet.
 */

const CARD_FONTS =
  "https://fonts.googleapis.com/css2?family=Fredoka:wght@500;600;700&family=Nunito:wght@600;700;800&display=swap"

interface Loaded {
  cards: PocketCard[]
  back: string
  noun: "trip" | "event"
  isPublic: boolean | null
}

async function loadCards(id: string): Promise<Loaded> {
  const supabase = createClient()
  const [{ data: trip, error }, { data: activities, error: stopsError }] = await Promise.all([
    supabase
      .from("itineraries")
      .select("id, slug, title, start_date, end_date, date_tbd, kind, location, user_id, timezone, show_on_discover, is_public")
      .eq("id", id)
      .maybeSingle(),
    supabase.from("activities").select("id, title, start_time, order_index, day, location, description").eq("itinerary_id", id),
  ])
  if (error || stopsError || !trip) throw new Error("not found")

  // Story 63: cards are printed by the owner and people on the plan, so they
  // carry the exact addresses the database hands this person.
  // Story 90: and the notes, the same way. Story 89: the cards and their QR
  // code carry the share link, which never changes, so a printed card keeps
  // opening the plan.
  const [{ data: exact }, { data: noteRows }, { data: shareToken }] = await Promise.all([
    supabase.rpc("trip_stop_addresses", { p_itinerary_id: id, p_guest_token: getGuestToken(), p_share_token: sharePass(id) }),
    supabase.rpc("trip_notes", { p_itinerary_id: id, p_guest_token: getGuestToken(), p_share_token: sharePass(id) }),
    supabase.rpc("trip_share_token", { p_itinerary_id: id }),
  ])
  const addresses = addressMap(exact)
  const notes = noteMap(noteRows).stops
  // Story 91: a note only when trip_notes() gave it, listed on discover or not.
  const stops = (activities || []).map((a: any) => ({
    ...a,
    ...(addresses[a.id] ? { location: addresses[a.id] } : {}),
    description: shownNote(a.description, notes[a.id], { listed: true }),
  }))

  // The maker's name is theirs to hide: no name, no credit line.
  let owner: { name?: string | null; username?: string | null } | null = null
  if (trip.user_id) {
    const { data } = await supabase.from("profiles").select("name, username").eq("id", trip.user_id).maybeSingle()
    owner = data || null
  }

  return {
    cards: buildCards({ ...trip, shareToken: typeof shareToken === "string" ? shareToken : null }, stops, owner),
    back: tripPath(trip),
    noun: tripNoun(isTripKind(trip.kind, trip.start_date, trip.end_date)),
    isPublic: trip.is_public ?? null,
  }
}

const CHOICE =
  "inline-flex min-h-[44px] items-center justify-center rounded-full border-2 border-brand-ink px-4 font-display text-sm font-bold lowercase transition"

function Choice({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={`${CHOICE} ${selected ? "bg-brand text-brand-ink" : "bg-white text-brand-ink hover:bg-brand-tint"}`}
    >
      {children}
    </button>
  )
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-2">
      <span className="text-[13px] font-semibold leading-[18px] text-brand-muted">{label}</span>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  )
}

function Shell({ children }: { children: ReactNode }) {
  return <div className="pocket-screen brand-page min-h-screen bg-brand-tint text-brand-ink">{children}</div>
}

export default function PocketCardsPrintPage() {
  const { id } = useParams<{ id: string }>()

  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [failed, setFailed] = useState(false)
  // The code on the cards is the plan's link: a copy only its owner can open is asked about first.
  const closed = useClosed(id, loaded?.isPublic)

  const [template, setTemplate] = useState<TemplateKey>("gradient")
  const [perPage, setPerPage] = useState<PerPage>(4)
  const [paper, setPaper] = useState<Paper>("letter")
  const [cutLines, setCutLines] = useState(true)
  const [skippedDays, setSkippedDays] = useState<number[]>([])

  useEffect(() => {
    if (!id) return
    let cancelled = false
    loadCards(id)
      .then((data) => {
        if (cancelled) return
        setPaper(defaultPaper(navigator.language))
        setLoaded(data)
      })
      .catch(() => !cancelled && setFailed(true))
    return () => {
      cancelled = true
    }
  }, [id])

  // The preview is the real sheet, shrunk to the width there is.
  const previewRef = useRef<HTMLDivElement>(null)
  const [available, setAvailable] = useState(0)
  useLayoutEffect(() => {
    const el = previewRef.current
    if (!el) return
    const measure = () => setAvailable(el.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [loaded])

  const days = useMemo(() => cardDays(loaded?.cards || []), [loaded])
  const cards = useMemo(
    () => (loaded?.cards || []).filter((c) => !skippedDays.includes(c.dayIndex)),
    [loaded, skippedDays],
  )
  const pages = useMemo(() => paginate(cards, perPage), [cards, perPage])

  if (failed) {
    return (
      <Shell>
        <main className="mx-auto flex min-h-screen max-w-md flex-col items-start justify-center gap-4 px-5">
          <h1 className="brand-heading brand-text-heading">we could not open this one</h1>
          <p className="text-base leading-6 text-brand-muted">it may not be shared yet, or the link may be wrong.</p>
          <Link href={`/event/${id}`} className="btn-brand-outline">
            <ArrowLeft className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
            go back
          </Link>
        </main>
      </Shell>
    )
  }

  if (!loaded) {
    return (
      <Shell>
        <main className="mx-auto max-w-6xl px-5 py-6" aria-busy="true">
          <span className="sr-only">getting your cards ready</span>
          <div className="brand-skeleton h-11 w-40 rounded-full" />
          <div className="mt-6 grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
            <div className="brand-skeleton h-72 rounded-3xl" />
            <div className="brand-skeleton aspect-[816/1056] w-full rounded-xl" />
          </div>
        </main>
      </Shell>
    )
  }

  const page = PAPERS[paper]
  const scale = previewScale(available, paper)
  // Whole pixels, so a sheet never spills a sliver onto an extra page.
  const printW = Math.floor(page.w)
  const printH = Math.floor(page.h)

  return (
    <Shell>
      <link rel="stylesheet" href={CARD_FONTS} precedence="default" />
      <style>{`
        @page { size: ${page.css}; margin: 0; }
        @media print {
          html, body {
            background: #fff !important;
            margin: 0 !important;
            padding: 0 !important;
            height: auto !important;
            overflow: visible !important;
          }
          .pocket-no-print, [data-sonner-toaster], [role="region"][aria-label*="otification"] { display: none !important; }
          .pocket-screen { background: #fff !important; min-height: 0 !important; }
          .pocket-main, .pocket-layout, .pocket-preview { display: block !important; margin: 0 !important; padding: 0 !important; max-width: none !important; }
          .pocket-frame {
            width: ${printW}px !important;
            height: ${printH}px !important;
            margin: 0 !important;
            border: 0 !important;
            border-radius: 0 !important;
            box-shadow: none !important;
            break-after: page;
            page-break-after: always;
            break-inside: avoid;
          }
          .pocket-frame:last-child { break-after: auto; page-break-after: auto; }
          .pocket-sheet { transform: none !important; }
          * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        }
      `}</style>

      <main className="pocket-main mx-auto max-w-6xl px-5 pb-16 pt-4">
        <div className="pocket-no-print">
          <Link
            href={loaded.back}
            className="inline-flex min-h-[44px] items-center gap-2 font-display text-sm font-bold text-brand-ink underline-offset-[3px] hover:underline"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
            back to {loaded.noun}
          </Link>
          <h1 className="brand-heading brand-text-heading mt-2">pocket cards</h1>
        </div>

        <div className="pocket-layout mt-5 grid items-start gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
          <section aria-label="print options" className="pocket-no-print brand-card flex flex-col gap-5 p-5">
            <Group label="card">
              {TEMPLATES.map((t) => (
                <Choice key={t.value} selected={template === t.value} onClick={() => setTemplate(t.value)}>
                  {t.label}
                </Choice>
              ))}
            </Group>

            <Group label="cards on a page">
              <Choice selected={perPage === 4} onClick={() => setPerPage(4)}>
                4 per page
              </Choice>
              <Choice selected={perPage === 1} onClick={() => setPerPage(1)}>
                1 per page
              </Choice>
            </Group>

            <Group label="paper">
              {(Object.keys(PAPERS) as Paper[]).map((key) => (
                <Choice key={key} selected={paper === key} onClick={() => setPaper(key)}>
                  {PAPERS[key].label}
                </Choice>
              ))}
            </Group>

            {days.length > 1 && (
              <Group label="days to print">
                {days.map((day, i) => {
                  const on = !skippedDays.includes(i)
                  return (
                    <Choice
                      key={i}
                      selected={on}
                      onClick={() => setSkippedDays((prev) => (on ? [...prev, i] : prev.filter((d) => d !== i)))}
                    >
                      {day.label}
                    </Choice>
                  )
                })}
              </Group>
            )}

            <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-base font-semibold">
              <input
                type="checkbox"
                checked={cutLines}
                onChange={(e) => setCutLines(e.target.checked)}
                className="h-5 w-5 accent-[var(--brand-ink)]"
              />
              cut lines
            </label>

            {closed && (
              <OpenByLinkAsk
                tripId={id}
                className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full border-2 border-brand-ink bg-white px-4 text-base font-semibold text-brand-ink transition hover:bg-brand-tint"
              />
            )}
            <div className="flex flex-col gap-2">
              <button type="button" onClick={() => window.print()} disabled={cards.length === 0} className="btn-brand w-full">
                <Printer className="h-[18px] w-[18px]" strokeWidth={2.5} aria-hidden="true" />
                print your plan
              </button>
              <p role="status" className="text-center text-sm leading-5 text-brand-muted">
                {summarySentence(pages.length, cards.length)}
              </p>
            </div>
          </section>

          <section aria-label="preview" ref={previewRef} className="pocket-preview flex min-w-0 flex-col items-center gap-5">
            {pages.map((sheet, i) => (
              <div
                key={i}
                className="pocket-frame relative overflow-hidden rounded-md bg-white shadow-[0_0_0_1px_var(--brand-line),0_6px_24px_rgba(31,20,32,0.12)]"
                style={{ width: page.w * scale, height: page.h * scale }}
              >
                <div
                  className="pocket-sheet absolute left-0 top-0"
                  style={{ width: page.w, height: page.h, transform: `scale(${scale})`, transformOrigin: "top left" }}
                >
                  <PocketSheet cards={sheet} template={template} paper={paper} perPage={perPage} cutLines={cutLines} />
                </div>
              </div>
            ))}
          </section>
        </div>
      </main>
    </Shell>
  )
}
