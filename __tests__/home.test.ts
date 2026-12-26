import { readFileSync, existsSync } from "fs"
import { join } from "path"
import { describe, expect, it } from "vitest"
import {
  countdown,
  editedText,
  feedSub,
  HOME_COPY,
  homeSections,
  isDated,
  needsAnswer,
  notFollowedYet,
  planMeta,
  planTag,
  restCountText,
  stopsSoFar,
  toHomeDraft,
  toHomePlan,
  welcomeLine,
  whosIn,
} from "@/lib/home"

const root = join(__dirname, "..")
const read = (file: string) => readFileSync(join(root, file), "utf8")

const TODAY = "2026-12-09"
const row = (over: Record<string, unknown> = {}) => ({
  id: "a",
  slug: "friendsmas",
  title: "Friendsmas Dinner",
  kind: "event",
  start_date: "2026-12-12",
  end_date: "2026-12-12",
  date_tbd: false,
  location: "San Antonio, TX",
  share_precise_location: true,
  is_public: true,
  is_owner: true,
  host_name: "Riley Stone",
  stolen_from_name: null,
  my_answer: null,
  going_names: ["Maya", "Jo", "Priya"],
  going_count: 6,
  created_at: "2026-11-01T10:00:00Z",
  ...over,
})
const plan = (over: Record<string, unknown> = {}) => toHomePlan(row(over))

describe("next up", () => {
  const mine = plan()
  const nye = plan({ id: "b", title: "nye rooftop", start_date: "2026-12-31", end_date: "2026-12-31", is_owner: false, host_name: "Dre", going_names: ["Dre", "Kofi"], going_count: 6 })
  const cabin = plan({ id: "c", title: "wimberley cabin weekend", kind: "trip", start_date: "2027-01-15", end_date: "2027-01-17", location: "Wimberley, TX", is_owner: false, host_name: "Tasha", my_answer: "going" })
  const nyc = plan({ id: "d", title: "3 days in nyc", kind: "trip", start_date: "2027-03-12", end_date: "2027-03-14", location: "New York, NY", stolen_from_name: "Maya" })
  const old = plan({ id: "e", title: "last summer", start_date: "2026-07-04", end_date: "2026-07-04" })
  const older = plan({ id: "f", title: "spring thing", start_date: "2026-04-02", end_date: "2026-04-02" })
  const undated = plan({ id: "g", title: "someday", start_date: null, end_date: null })
  const declined = plan({ id: "h", title: "skipped", start_date: "2026-12-10", is_owner: false, my_answer: "no" })

  const sections = homeSections([nyc, old, undated, cabin, declined, nye, older, mine], TODAY)

  it("is the soonest thing coming up", () => {
    expect(sections.nextUp?.id).toBe("a")
  })

  it("lists invitations that need an answer apart from everything else", () => {
    expect(sections.unanswered.map((p) => p.id)).toEqual(["b"])
    expect(sections.answered.map((p) => p.id)).toEqual(["c", "d"])
  })

  it("keeps the past apart, most recent first", () => {
    expect(sections.past.map((p) => p.id)).toEqual(["e", "f"])
  })

  it("leaves out an invitation answered can't", () => {
    const all = [sections.nextUp, ...sections.unanswered, ...sections.answered, ...sections.undated, ...sections.past]
    expect(all.some((p) => p?.id === "h")).toBe(false)
  })

  it("puts an unanswered invitation next up when it is the soonest", () => {
    const only = homeSections([cabin, nye], TODAY)
    expect(only.nextUp?.id).toBe("b")
    expect(needsAnswer(only.nextUp!)).toBe(true)
    expect(only.unanswered).toEqual([])
  })

  it("has nothing next up for someone brand new", () => {
    expect(homeSections([], TODAY)).toEqual({ nextUp: null, cohosting: [], unanswered: [], answered: [], undated: [], past: [] })
  })

  it("counts something happening today as coming up", () => {
    const today = plan({ id: "t", start_date: TODAY, end_date: TODAY })
    expect(homeSections([today], TODAY).nextUp?.id).toBe("t")
  })
})

describe("no date yet", () => {
  const dated = plan({ id: "d1", title: "dated", start_date: "2027-06-01", end_date: "2027-06-01", created_at: "2026-01-01T00:00:00Z" })
  const newest = plan({ id: "u1", title: "newest, no date", start_date: null, end_date: null, created_at: "2026-12-09T00:00:00Z" })
  const tbd = plan({ id: "u2", title: "date to be decided", start_date: "2026-12-11", date_tbd: true, created_at: "2026-12-01T00:00:00Z" })
  const invite = plan({ id: "u3", title: "undated invite", start_date: null, is_owner: false, created_at: "2026-11-01T00:00:00Z" })

  it("never takes next up, however new it is", () => {
    const sections = homeSections([newest, tbd, invite, dated], TODAY)
    expect(sections.nextUp?.id).toBe("d1")
    expect(sections.unanswered).toEqual([])
    expect(sections.answered).toEqual([])
  })

  it("sits in its own group, what needs an answer first, then newest", () => {
    expect(homeSections([newest, tbd, invite, dated], TODAY).undated.map((p) => p.id)).toEqual(["u3", "u1", "u2"])
  })

  it("leaves next up empty when nothing has a date", () => {
    const sections = homeSections([newest, tbd], TODAY)
    expect(sections.nextUp).toBeNull()
    expect(sections.undated.map((p) => p.id)).toEqual(["u1", "u2"])
  })

  it("keeps something that started earlier and is still on as next up", () => {
    const on = plan({ id: "o", kind: "trip", start_date: "2026-12-01", end_date: "2027-01-05" })
    expect(homeSections([dated, on, newest], TODAY).nextUp?.id).toBe("o")
  })

  it("is printed once on a card", () => {
    expect(isDated(newest)).toBe(false)
    expect(isDated(tbd)).toBe(false)
    expect(isDated(dated)).toBe(true)
    expect(planMeta(newest).match(/no date yet/g)).toHaveLength(1)
    const src = readFileSync(join(process.cwd(), "components/home/signed-in-home.tsx"), "utf8")
    expect(src).toContain("{isDated(plan) && <p")
    expect(src).not.toMatch(/<p[^>]*>\{countdown\(plan\)\}<\/p>\s*<h3/)
  })
})

describe("countdown", () => {
  const at = (start: string | null, end: string | null = start) => countdown({ startDate: start, endDate: end, dateTbd: false }, TODAY)

  it("counts days, then weeks, then months", () => {
    expect(at("2026-12-12")).toBe("in 3 days")
    expect(at("2026-12-31")).toBe("in 22 days")
    expect(at("2027-01-15")).toBe("in 5 weeks")
    expect(at("2027-03-12")).toBe("in 3 months")
    expect(at("2028-03-12")).toBe("in over a year")
  })

  it("names today, tomorrow and something under way", () => {
    expect(at(TODAY)).toBe("today")
    expect(at("2026-12-10")).toBe("tomorrow")
    expect(at("2026-12-07", "2026-12-11")).toBe("happening now")
  })

  it("says so when there is no date", () => {
    expect(at(null)).toBe("no date yet")
    expect(countdown({ startDate: "2026-12-12", endDate: null, dateTbd: true }, TODAY)).toBe("no date yet")
  })
})

describe("the words on a card", () => {
  const now = new Date(2026, 11, 9)

  it("shows the date then the town, as typed", () => {
    expect(planMeta(plan(), now)).toBe("sat, dec 12 · San Antonio")
    expect(planMeta(plan({ start_date: "2027-01-15", end_date: "2027-01-17", location: "Wimberley, TX" }), now)).toBe("jan 15–17, 2027 · Wimberley")
    expect(planMeta(plan({ start_date: null, location: null }), now)).toBe("no date yet")
  })

  it("says who invited them or who it was stolen from", () => {
    expect(planTag(plan())).toBe("")
    expect(planTag(plan({ is_owner: false, host_name: "Dre Moss" }))).toBe("invited by Dre")
    expect(planTag(plan({ stolen_from_name: "Maya" }))).toBe("stolen from Maya")
    expect(planTag(plan({ is_owner: false, host_name: "dre@example.com" }))).toBe("invited by dre")
  })

  it("lists who is in", () => {
    expect(whosIn(plan())).toEqual({ faces: ["M", "J", "P"], text: "Maya, Jo, Priya +3 in" })
    expect(whosIn(plan({ going_names: [], going_count: 0 })).text).toBe("no one’s in yet")
    expect(whosIn(plan({ going_names: ["Tasha", "Sam"], going_count: 2 })).text).toBe("Tasha, Sam in")
  })

  it("adds the viewer the moment they say they are in", () => {
    const invite = plan({ is_owner: false, going_names: ["Dre", "Kofi"], going_count: 6 })
    expect(whosIn(invite).text).toBe("Dre, Kofi +4 in")
    expect(whosIn(invite, "going").text).toBe("you, Dre, Kofi +4 in")
    expect(whosIn(invite, "maybe").text).toBe("Dre, Kofi +4 in")
    expect(whosIn(plan({ is_owner: false, going_names: [], going_count: 0 }), "going").text).toBe("you in")
  })

  it("counts what is left beside “also coming up”", () => {
    expect(restCountText(1, 2)).toBe("1 needs an answer")
    expect(restCountText(2, 0)).toBe("2 need an answer")
    expect(restCountText(0, 3)).toBe("3 more")
    expect(restCountText(0, 0)).toBe("")
  })

  it("greets by first name, as typed", () => {
    expect(welcomeLine("Riley Stone")).toBe("hey Riley, welcome in")
    expect(welcomeLine("")).toBe("hey, welcome in")
  })

  it("calls things trips and events, never plans or itineraries", () => {
    const words = [...Object.values(HOME_COPY), feedSub("following"), feedSub("discover")].join(" ")
    expect(words).not.toMatch(/\bplans?\b|itinerar/i)
    expect(words).toBe(words.toLowerCase())
    for (const file of ["components/home/signed-in-home.tsx", "components/home/home-feed.tsx"]) {
      const text = read(file).replace(/\/\/.*|\/\*[\s\S]*?\*\/|import .*|\{[^{}<>]*\}/g, "")
      const shown = Array.from(text.matchAll(/>([^<>{}]+)</g), (m) => m[1]).join(" ")
      expect(shown, file).not.toMatch(/\bplans?\b|itinerar/i)
    }
  })
})

describe("drafts", () => {
  const now = new Date(2026, 11, 9, 15, 0)

  it("says when one was last edited", () => {
    expect(editedText(new Date(2026, 11, 9, 14, 59, 40).toISOString(), now)).toBe("edited just now")
    expect(editedText(new Date(2026, 11, 9, 14, 20).toISOString(), now)).toBe("edited 40 minutes ago")
    expect(editedText(new Date(2026, 11, 9, 13, 0).toISOString(), now)).toBe("edited 2 hours ago")
    expect(editedText(new Date(2026, 11, 8, 10, 0).toISOString(), now)).toBe("edited yesterday")
    expect(editedText(new Date(2026, 11, 5, 10, 0).toISOString(), now)).toBe("edited 4 days ago")
    expect(editedText(new Date(2026, 10, 2, 10, 0).toISOString(), now)).toBe("edited nov 2")
    expect(editedText(new Date(2025, 10, 2, 10, 0).toISOString(), now)).toBe("edited nov 2, 2025")
  })

  it("counts the stops so far", () => {
    expect(stopsSoFar(0)).toBe("no stops yet")
    expect(stopsSoFar(1)).toBe("1 stop so far")
    expect(stopsSoFar(4)).toBe("4 stops so far")
  })

  it("reads a draft from the old form and one from step 3 the same way", () => {
    const old = toHomeDraft(
      {
        id: "d1",
        title: "",
        type: "trip",
        updated_at: new Date(2026, 11, 9, 13, 0).toISOString(),
        activities: [{ day: "Day 1", title: "coffee" }, { day: "Day 2", title: "tacos" }, { day: "", title: "" }],
      },
      now,
    )
    expect(old).toEqual({ id: "d1", kind: "trip", title: "untitled", edited: "edited 2 hours ago", stops: "2 stops so far" })
    expect(toHomeDraft({ id: "d2", title: "sunday taco crawl", type: "event", updated_at: null, created_at: null }, now)).toMatchObject({
      kind: "event",
      title: "sunday taco crawl",
      stops: "no stops yet",
    })
  })

  it("asks before deleting, in the shared sheet, which says it can't be undone", () => {
    const page = read("components/home/signed-in-home.tsx")
    expect(page).toContain("<DeleteSheet ask={deleteDraftAsk(draft.title)}")
    expect(read("lib/trip-delete.ts")).toContain("this can't be undone.")
    expect(page).toContain("keep going")
    expect(page).not.toContain("confirm(")
  })
})

describe("steal something next", () => {
  it("leaves the viewer and the people they follow out of discover", () => {
    const cards = [{ author: { id: "me" } }, { author: { id: "followed" } }, { author: { id: "stranger" } }, { author: { id: null } }]
    expect(notFollowedYet(cards, "me", ["followed"])).toEqual([{ author: { id: "stranger" } }, { author: { id: null } }])
  })

  it("draws the person-first card from discover behind both tabs", () => {
    const feed = read("components/home/home-feed.tsx")
    expect(feed).toContain("<DiscoverCard")
    expect(feed).toContain("fetchFollowingCards")
    expect(feed).toContain("fetchDiscoverCards")
  })
})

describe("the signed-in home page", () => {
  const page = read("components/home/signed-in-home.tsx")

  it("is what / and /dashboard show", () => {
    expect(read("components/home/home-gate.tsx")).toContain("<SignedInHome")
    expect(read("app/dashboard/page.tsx")).toContain("<SignedInHome")
    expect(existsSync(join(root, "components/feed-page.tsx"))).toBe(false)
  })

  it("keeps “start something” in the header, with no second pinned bar", () => {
    expect(read("components/app-header.tsx")).toContain("<StartLink")
    expect(page).not.toMatch(/\bfixed\b|sticky/)
  })

  it("answers an invitation with the same call the trip page makes", () => {
    expect(read("lib/home-data.ts")).toContain('rpc("rsvp_to_event"')
    expect(page).toContain("are you in?")
  })

  it("never puts an unanswered invitation in the sideways row", () => {
    expect(page).toMatch(/unanswered\.map[\s\S]{0,120}className="w-full"/)
    expect(page).toMatch(/aria-label="needs your answer" className=\{STACK\}/)
  })

  it("keeps the past collapsed behind “show”", () => {
    expect(page).toContain("past · {past.length}")
    expect(page).toContain("useState(false)")
    expect(page).toContain('pastOpen ? "hide" : "show"')
  })
})

describe("co-hosting (story 118)", () => {
  const theirs = (over: Record<string, unknown>) => plan({ is_owner: false, host_name: "Sid", cohost: true, ...over })
  const lake = theirs({ id: "lake", title: "lake", start_date: "2026-12-20", end_date: "2026-12-20" })
  const cant = theirs({ id: "cant", title: "cant", start_date: "2026-12-10", end_date: "2026-12-10", my_answer: "no" })
  const someday = theirs({ id: "someday", start_date: null, end_date: null })
  const over = theirs({ id: "over", start_date: "2026-07-04", end_date: "2026-07-04" })
  const ids = (list: { id: string }[]) => list.map((p) => p.id)

  it("lists what they co-host on its own, not among invitations or plans with no date", () => {
    const s = homeSections([someday, over, cant, lake, plan()], TODAY)
    expect(s.nextUp?.id).toBe("a")
    expect(ids(s.cohosting)).toEqual(["cant", "lake", "someday"])
    expect([...ids(s.unanswered), ...ids(s.answered), ...ids(s.undated)]).toEqual([])
    expect(ids(s.past)).toEqual(["over"])
  })

  it("can be what's next, once, unless they said they can't", () => {
    const s = homeSections([cant, lake], TODAY)
    expect(s.nextUp?.id).toBe("lake")
    expect(ids(s.cohosting)).toEqual(["cant"])
  })

  it("isn't an invitation waiting for an answer, and says whose plan it is", () => {
    expect(needsAnswer(lake)).toBe(false)
    expect(planTag(lake)).toBe("co-hosting with Sid")
    expect(plan({ cohost: true }).cohost).toBe(false)
  })
})
