import { describe, expect, it } from "vitest"
import { HOUSE_ACCOUNT, PLANS } from "../supabase/seeds/discover-picks/plans.mjs"
import { buildSql, pickPlans } from "../scripts/seed-discover-picks.mjs"
import { placeKey } from "@/lib/place-key"

type Stop = [number, string, string, string]
type Plan = {
  key: string
  title: string
  kind: "trip" | "event"
  place: string
  route?: string
  days: number
  line: string
  stops: Stop[]
  covers: string[]
}
const plans = PLANS as unknown as Plan[]

// Sid's list, 11 Dec 2026: plan → number of stops.
const EXPECTED: Record<string, number> = {
  "knight out in mont saint-michel": 8,
  "clothes shopping in singapore": 10,
  "oaxaca food tour": 11,
  "mexico city food tour": 11,
  "la food tour": 9,
  "friend date: the post-breakup reset": 7,
  "miami weekend with the boys": 10,
  "miami weekend with the girls": 10,
  "surf trip in florida": 9,
  "the outer banks": 11,
  "thailand on a backpacker budget": 14,
  "cambodia, slow": 13,
  "kazakhstan from almaty": 11,
  "uzbekistan by train": 14,
  // Added by Sid 12 Dec 2026.
  "santorini, the caldera and the port below it": 11,
}

describe("seed plans for discover", () => {
  it("has the fifteen plans from Sid's lists with the right number of stops", () => {
    expect(plans.map((p) => p.title).sort()).toEqual(Object.keys(EXPECTED).sort())
    for (const p of plans) expect([p.title, p.stops.length]).toEqual([p.title, EXPECTED[p.title]])
    expect(new Set(plans.map((p) => p.key)).size).toBe(plans.length)
  })

  it("keeps titles and lines lowercase", () => {
    for (const p of plans) {
      expect(p.title).toBe(p.title.toLowerCase())
      expect(p.line).toBe(p.line.toLowerCase())
    }
  })

  it("puts every stop on a day within the trip, in order, ending on the last day", () => {
    for (const p of plans) {
      const days = p.stops.map((s) => s[0])
      expect(days.every((d) => Number.isInteger(d) && d >= 1 && d <= p.days)).toBe(true)
      expect([...days].sort((a, b) => a - b)).toEqual(days)
      expect([p.title, days[days.length - 1]]).toEqual([p.title, p.days])
    }
  })

  it("has public-safe notes: no (check) markers, codes or bookings under a name", () => {
    for (const p of plans) {
      for (const [, title, note, location] of p.stops) {
        for (const text of [title, note, location]) {
          expect(text).not.toMatch(/\(check/i)
          expect(text).not.toMatch(/(?<![Dd]ress )\bcode\b|\bconfirmation\b|\bunder [A-Z][a-z]+\b|\b\d{5,}\b/)
        }
        expect(note.length).toBeGreaterThan(0)
      }
    }
  })

  it("gives each plan a place that discover's place mode can match", () => {
    for (const p of plans) {
      const key = placeKey(p.place)
      expect(key, p.place).not.toBeNull()
      expect(key!.town).not.toMatch(/ and /)
      if (p.route) expect(p.route.toLowerCase().startsWith(key!.town)).toBe(true)
    }
  })

  it("lists three cover ideas per plan and loads no cover photos", () => {
    for (const p of plans) expect(p.covers).toHaveLength(3)
    expect(buildSql(PLANS)).not.toMatch(/cover_image_url|image_url|cover_media/)
  })

  it("builds SQL that is public, listed, undated, and skips plans already loaded", () => {
    const sql: string = buildSql(pickPlans(PLANS, { only: ["thailand"] }))
    expect(sql).toContain(`username = '${HOUSE_ACCOUNT.username}'`)
    expect(sql).toContain("raise exception 'house account % not found")
    expect(sql).toContain("null, null, true,\n     true, true, false)")
    expect(sql).toMatch(/if exists \(select 1 from public\.itineraries where user_id = v_owner and title = 'thailand on a backpacker budget'\)/)
    expect(sql.match(/\(v_id, v_owner, /g)).toHaveLength(14)
    expect(sql).not.toMatch(/\bdelete\b|\btruncate\b/i)
    // The only update is turning on story 90's switch on the plan just made.
    expect(sql.match(/\bupdate\b/gi)).toEqual(["update"])
    expect(sql).toContain("update public.itineraries set show_notes_public = true where id = $1' using v_id")
  })

  it("escapes quotes in stop text", () => {
    const sql: string = buildSql(pickPlans(PLANS, { only: ["miami-boys"] }))
    expect(sql).toContain("'Joe''s Stone Crab'")
  })

  it("refuses an unknown plan key", () => {
    expect(() => pickPlans(PLANS, { only: ["atlantis"] })).toThrow(/unknown plan/)
  })
})
