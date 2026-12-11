import { readFileSync } from "node:fs"
import { join } from "node:path"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { stopStartTime } from "@/lib/stop-times"
import { PocketCard, PocketSheet } from "@/components/pocket-cards/pocket-card"
import {
  buildCards,
  CARD,
  cardDays,
  defaultPaper,
  GAP,
  madeBy,
  MM,
  paginate,
  PAPERS,
  previewScale,
  sheetLayout,
  MIN_TEXT_PT,
  PT,
  splitStops,
  stopHeight,
  STOPS_HEIGHT,
  stopNameSize,
  summarySentence,
  TEMPLATES,
  titleSize,
  type Paper,
  type PerPage,
  type TemplateKey,
} from "@/lib/pocket-cards"

const TZ = "America/Chicago"
const TRIP = { id: "1a2b3c4d-1111-4222-8333-444455556666", slug: "lisbon", title: "Lisbon in a Day", location: "Lisbon, Portugal", timezone: TZ }
const at = (day: string, time: string) => stopStartTime(day, time, TZ)
const stop = (title: string, start_time: string | null = null, order_index = 0, day: string | null = null) => ({
  title,
  start_time,
  order_index,
  day,
})
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")
const page = readFileSync(join(process.cwd(), "app/itinerary/[id]/print/pocket-cards.tsx"), "utf8")

describe("what goes on a pocket card", () => {
  it("has the title, day, place, stops with times, short link and maker", () => {
    const [card, ...rest] = buildCards(
      { ...TRIP, start_date: "2027-05-15", end_date: "2027-05-15" },
      [stop("Fado dinner", at("2027-05-15", "20:30")), stop("Pastéis de Belém", at("2027-05-15", "09:30"))],
      { name: "Jordan Lee" },
    )
    expect(rest).toHaveLength(0)
    expect(card.title).toBe("Lisbon in a Day")
    expect(card.date).toBe("sat may 15, 2027")
    expect(card.place).toBe("Lisbon, Portugal")
    expect(card.day).toBe("")
    expect(card.url).toBe("tinerary.com/p/lisbon")
    expect(card.qr).toBe("https://tinerary.com/p/lisbon")
    expect(card.by).toBe("made by Jordan")
    expect(card.stops).toEqual([
      { n: 1, name: "Pastéis de Belém", time: "9:30 am", address: "", note: "" },
      { n: 2, name: "Fado dinner", time: "8:30 pm", address: "", note: "" },
    ])
  })

  it("prints 'date tbd' and leaves times off when there are none", () => {
    const [card] = buildCards({ ...TRIP, start_date: null, location: null }, [stop("dinner", null, 0), stop("karaoke", null, 1)])
    expect(card.date).toBe("date tbd")
    expect(card.place).toBe("")
    expect(card.by).toBe("")
    expect(card.stops.map((s) => s.time)).toEqual(["", ""])
  })

  it("never prints an invented date for a plan flagged as undated", () => {
    const [card] = buildCards({ ...TRIP, start_date: "2027-05-15", date_tbd: true }, [stop("dinner", at("2027-05-15", "19:00"))])
    expect(card.date).toBe("date tbd")
  })

  it("makes one card per day of a trip, each saying which day it is", () => {
    const cards = buildCards({ ...TRIP, start_date: "2027-10-04", end_date: "2027-10-08" }, [
      stop("ramen", at("2027-10-05", "13:00")),
      stop("market", at("2027-10-05", "08:00")),
      stop("temple", at("2027-10-07", "10:00")),
    ])
    expect(cards.map((c) => c.day)).toEqual(["day 2 of 5", "day 4 of 5"])
    expect(cards.map((c) => c.date)).toEqual(["tue oct 5, 2027", "thu oct 7, 2027"])
    expect(cards[0].stops.map((s) => s.name)).toEqual(["market", "ramen"])
    expect(cards[1].stops[0].n).toBe(1)
  })

  it("counts the cards when the days do not sit inside the trip's dates", () => {
    const cards = buildCards({ ...TRIP, start_date: null }, [stop("a", null, 0, "Day 1"), stop("b", null, 1, "Day 2")])
    expect(cards.map((c) => c.day)).toEqual(["day 1 of 2", "day 2 of 2"])
    expect(cards.map((c) => c.date)).toEqual(["date tbd", "date tbd"])
  })

  it("puts at most six stops on a card and carries the rest onto another", () => {
    const stops = Array.from({ length: 8 }, (_, i) => stop(`stop ${i + 1}`, null, i))
    const cards = buildCards({ ...TRIP, start_date: "2027-05-15" }, stops)
    expect(cards.map((c) => c.stops.length)).toEqual([6, 2])
    expect(cards[1].stops.map((s) => s.n)).toEqual([7, 8])
    expect(cardDays(cards)).toEqual([{ label: "day 1", stops: 8, cards: 2 }])
  })

  it("still makes a card for a plan with no stops", () => {
    const cards = buildCards({ ...TRIP, start_date: "2027-05-15", end_date: "2027-05-17" }, [])
    expect(cards).toHaveLength(1)
    expect(cards[0].date).toBe("may 15 – 17, 2027")
    expect(cards[0].stops).toEqual([])
  })

  it("credits the maker by first name, or not at all", () => {
    expect(madeBy({ name: "Maya Okafor" })).toBe("made by Maya")
    expect(madeBy({ name: "", username: "sam_w" })).toBe("made by sam_w")
    // Story 70: until a name exists, "someone".
    expect(madeBy(null)).toBe("")
    expect(madeBy({ name: " " })).toBe("made by someone")
  })
})

describe("the sheet", () => {
  it("makes a card 88 x 125 mm", () => {
    expect(CARD.w / MM).toBeCloseTo(88, 6)
    expect(CARD.h / MM).toBeCloseTo(125, 6)
  })

  for (const paper of ["letter", "a4"] as Paper[]) {
    for (const perPage of [4, 1] as PerPage[]) {
      it(`fits ${perPage} on ${paper}, centred, with every cut line on the paper`, () => {
        const { slots, marks } = sheetLayout(paper, perPage)
        const { w, h } = PAPERS[paper]
        expect(slots).toHaveLength(perPage)
        for (const s of slots) {
          expect(s.w).toBeCloseTo(CARD.w)
          expect(s.h).toBeCloseTo(CARD.h)
        }
        const left = Math.min(...slots.map((s) => s.x))
        const right = Math.max(...slots.map((s) => s.x + s.w))
        const top = Math.min(...slots.map((s) => s.y))
        const bottom = Math.max(...slots.map((s) => s.y + s.h))
        expect(left).toBeCloseTo(w - right)
        expect(top).toBeCloseTo(h - bottom)
        // Marks stay on the sheet, clear of a home printer's unprintable edge, and off the cards.
        expect(marks).toHaveLength(perPage === 4 ? 16 : 8)
        for (const m of marks) {
          expect(m.x).toBeGreaterThan(4 * MM)
          expect(m.y).toBeGreaterThan(4 * MM)
          expect(m.x + m.w).toBeLessThan(w - 4 * MM)
          expect(m.y + m.h).toBeLessThan(h - 4 * MM)
          const onCards = m.x + m.w > left && m.x < right && m.y + m.h > top && m.y < bottom
          expect(onCards).toBe(false)
        }
      })
    }
  }

  it("matches the approved letter sheet", () => {
    const { slots, marks } = sheetLayout("letter", 4)
    expect(slots[0].x).toBeCloseTo(67.85, 0)
    expect(slots[0].y).toBeCloseTo(48.05, 0)
    expect(slots[1].x - slots[0].x - CARD.w).toBeCloseTo(GAP)
    expect(Math.min(...marks.map((m) => m.y))).toBeCloseTo(24, 0)
  })

  it("draws cut lines only around the cards that are on a part-filled sheet", () => {
    const full = sheetLayout("letter", 4)
    const one = sheetLayout("letter", 4, 1)
    const three = sheetLayout("letter", 4, 3)
    expect(one.slots).toEqual(full.slots)
    expect(one.marks).toHaveLength(8)
    expect(three.marks).toHaveLength(16)
    const first = full.slots[0]
    for (const m of one.marks) {
      expect(m.x).toBeLessThan(first.x + first.w + 20)
      expect(m.y).toBeLessThan(first.y + first.h + 20)
    }
  })

  it("cuts cards into pages and says how many in one sentence", () => {
    expect(paginate([1, 2, 3, 4, 5], 4)).toEqual([[1, 2, 3, 4], [5]])
    expect(paginate([1, 2], 1)).toEqual([[1], [2]])
    expect(summarySentence(1, 4)).toBe("1 page, 4 cards")
    expect(summarySentence(1, 1)).toBe("1 page, 1 card")
    expect(summarySentence(2, 5)).toBe("2 pages, 5 cards")
    expect(summarySentence(0, 0)).toBe("pick a day to print")
  })

  it("guesses the paper from where the browser is set up", () => {
    expect(defaultPaper("en-US")).toBe("letter")
    expect(defaultPaper("es-MX")).toBe("letter")
    expect(defaultPaper("en-GB")).toBe("a4")
    expect(defaultPaper("de-DE")).toBe("a4")
    expect(defaultPaper("en")).toBe("letter")
    expect(defaultPaper(undefined)).toBe("letter")
  })

  it("shrinks the preview to the width there is and never enlarges it", () => {
    expect(previewScale(335, "letter")).toBeCloseTo(335 / 816)
    expect(previewScale(2000, "letter")).toBe(1)
    expect(previewScale(0, "a4")).toBe(1)
    expect(previewScale(335, "a4") * PAPERS.a4.w).toBeCloseTo(335)
  })

  it("steps long titles and full cards down in size", () => {
    expect(titleSize("gradient", "saturday night out")).toBe(28)
    expect(titleSize("ink", "x".repeat(41))).toBe(19)
    expect(titleSize("wildcard", "x".repeat(30))).toBe(21)
    expect(stopNameSize(3)).toBe(14)
    expect(stopNameSize(6)).toBe(11.5)
  })
})

describe("the three cards", () => {
  const [card] = buildCards(
    { ...TRIP, title: "Tokyo, Finally", slug: "tokyo", location: "Tokyo, Japan", start_date: "2027-10-04", end_date: "2027-10-08" },
    [stop("Ramen in Shibuya", at("2027-10-05", "13:00")), stop("teamLab Planets", at("2027-10-05", "10:30"))],
    { name: "Sam" },
  )

  it("offers gradient, ink saver and wildcard, and nothing else", () => {
    expect(TEMPLATES.map((t) => t.label)).toEqual(["gradient", "ink saver", "wildcard"])
  })

  for (const template of ["gradient", "ink", "wildcard"] as TemplateKey[]) {
    it(`${template}: title, date, place, day, stops, times, qr, short link, maker and logo`, () => {
      const html = renderToStaticMarkup(createElement(PocketCard, { card, template }))
      const t = text(html)
      for (const piece of [
        "Tokyo, Finally",
        "tue oct 5, 2027",
        "Tokyo, Japan",
        "day 2 of 5",
        "teamLab Planets",
        "10:30 am",
        "Ramen in Shibuya",
        "1:00 pm",
        "scan for the live plan",
        "tinerary.com/p/tokyo",
        "made by Sam",
        "tinerary",
      ]) {
        expect(t).toContain(piece)
      }
      // Nothing a person typed is lowercased, by the code or by a style.
      expect(html).not.toContain("text-transform")
      expect(html).toContain("<svg")
      expect(t).not.toContain("planned by")
    })
  }

  it("ink saver uses black on white only", () => {
    const html = renderToStaticMarkup(createElement(PocketCard, { card, template: "ink" }))
    const colours = new Set((html.match(/#[0-9A-Fa-f]{6}\b/g) || []).map((c) => c.toUpperCase()))
    expect([...colours].sort()).toEqual(["#000000", "#FFFFFF"])
    expect(html).not.toContain("gradient")
  })

  it("draws cut lines only when asked", () => {
    const sheet = (cutLines: boolean) =>
      renderToStaticMarkup(createElement(PocketSheet, { cards: [card], template: "gradient", paper: "letter", perPage: 4, cutLines }))
    expect(sheet(true)).toContain("data-cut-lines")
    expect(sheet(false)).not.toContain("data-cut-lines")
  })
})

describe("the print screen", () => {
  it("uses plain words for its controls", () => {
    for (const words of ["print your plan", "4 per page", "1 per page", "cut lines"]) {
      expect(page).toContain(words)
    }
  })

  it("has one sentence where the counters were, and none of the old templates", () => {
    expect(page).toContain("summarySentence(")
    expect(page).not.toMatch(/SELECTED|BLANKS|PAGES:|PRINT ENGINE|CROP MARKS|4-UP|1-UP/)
    expect(page).not.toMatch(/Tokyo Timeline|Wavy Garden|Playfair|Caprasimo|JetBrains/)
  })

  it("is styled with the brand tokens", () => {
    expect(page).toContain("brand-page")
    expect(page).toContain("btn-brand")
    expect(page).not.toMatch(/#1a1a18|#F4C84A/i)
  })
})


describe("the details travel with the plan", () => {
  const detailed = (title: string, location: string | null, description: string | null, time = "09:00") => ({
    ...stop(title, at("2027-05-15", time)),
    location,
    description,
  })
  const DAY = { ...TRIP, start_date: "2027-05-15", end_date: "2027-05-15" }

  it("prints each stop's address and note under it, exactly as typed", () => {
    const [card] = buildCards(DAY, [detailed("Dinner at Loro", "2115 S Lamar Blvd, Austin, TX", "Bring cash.\nAsk for Sam McAllister")], { name: "Jordan" })
    expect(card.stops[0]).toMatchObject({ name: "Dinner at Loro", address: "2115 S Lamar Blvd, Austin, TX", note: "Bring cash.\nAsk for Sam McAllister" })
    for (const template of ["gradient", "ink", "wildcard"] as TemplateKey[]) {
      const html = renderToStaticMarkup(createElement(PocketCard, { card, template }))
      const t = text(html)
      expect(t).toContain("Dinner at Loro")
      expect(t).toContain("2115 S Lamar Blvd, Austin, TX")
      expect(t).toContain("Bring cash.")
      expect(t).toContain("Ask for Sam McAllister")
      // The address and the note come after the name they belong to.
      expect(html.indexOf("data-stop-name")).toBeLessThan(html.indexOf("data-stop-address"))
      expect(html.indexOf("data-stop-address")).toBeLessThan(html.indexOf("data-stop-note"))
    }
  })

  it("leaves no empty line under a stop without an address or a note", () => {
    const [card] = buildCards(DAY, [detailed("Coffee", null, null)])
    const html = renderToStaticMarkup(createElement(PocketCard, { card, template: "gradient" }))
    expect(html).not.toContain("data-stop-address")
    expect(html).not.toContain("data-stop-note")
  })

  it("continues on a second card when the details do not fit, and leaves no stop out", () => {
    const note = "Meet by the fountain at the north entrance and bring your ticket, a jacket and some cash."
    const stops = Array.from({ length: 6 }, (_, i) => detailed(`Stop number ${i + 1}`, `${100 + i} Congress Avenue, Austin, TX 78701`, note, `1${i}:00`))
    const cards = buildCards(DAY, stops)
    expect(cards.length).toBeGreaterThan(1)
    expect(cards.flatMap((c) => c.stops.map((s) => s.name))).toEqual(stops.map((s) => s.title))
    expect(cards.flatMap((c) => c.stops.map((s) => s.n))).toEqual([1, 2, 3, 4, 5, 6])
    for (const card of cards) {
      expect(card.stops.length).toBeGreaterThan(0)
      // What is on each card fits the room a card has.
      const used = card.stops.reduce((sum, s) => sum + stopHeight(s), 0)
      expect(card.stops.length === 1 || used <= STOPS_HEIGHT).toBe(true)
      expect(card.title).toBe("Lisbon in a Day")
    }
  })

  it("six plain stops still share one card, as before", () => {
    const cards = buildCards(DAY, Array.from({ length: 6 }, (_, i) => detailed(`Stop ${i + 1}`, null, null, `1${i}:00`)))
    expect(cards).toHaveLength(1)
    expect(splitStops(cards[0].stops)).toHaveLength(1)
  })

  it("never prints anything smaller than 7pt, however full the card", () => {
    const note = "x".repeat(400)
    const cards = buildCards(DAY, Array.from({ length: 12 }, (_, i) => detailed(`A long stop name number ${i + 1} that wraps`, "1 Long Address Road, Somewhere Far Away, TX 78701", note, "10:00")))
    for (const card of cards) {
      for (const template of ["gradient", "ink", "wildcard"] as TemplateKey[]) {
        const html = renderToStaticMarkup(createElement(PocketCard, { card, template }))
        const sizes = [...html.matchAll(/font-size:([0-9.]+)px/g)].map((m) => Number(m[1]))
        expect(sizes.length).toBeGreaterThan(5)
        expect(Math.min(...sizes) / PT).toBeGreaterThanOrEqual(MIN_TEXT_PT)
      }
    }
  })

  it("asks the database for each stop's address and note", () => {
    expect(page).toMatch(/select\("id, title, start_time, order_index, day, location, description"\)/)
  })
})
