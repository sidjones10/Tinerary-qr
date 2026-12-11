import { beforeEach, describe, expect, it, vi } from "vitest"

// Story 36: "download your data" stays, and the export works.
const rows: Record<string, any[]> = {}
let signedIn: { id: string } | null = null
const asked: string[] = []

function table(name: string) {
  asked.push(name)
  let list = [...(rows[name] ?? [])]
  const q: any = {
    select: () => q,
    eq: (col: string, val: unknown) => ((list = list.filter((r) => r[col] === val)), q),
    in: (col: string, vals: unknown[]) => ((list = list.filter((r) => vals.includes(r[col]))), q),
    single: () => Promise.resolve(list.length === 1 ? { data: list[0], error: null } : { data: null, error: { message: "no rows" } }),
    then: (ok: any, bad: any) => Promise.resolve({ data: list, error: null }).then(ok, bad),
  }
  return q
}

vi.mock("@/utils/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: signedIn }, error: null }) },
    from: table,
  }),
}))

import { GET } from "@/app/api/user/export-data/route"

const me = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const someoneElse = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"

beforeEach(() => {
  asked.length = 0
  signedIn = { id: me }
  Object.assign(rows, {
    my_profile: [{ id: me, name: "maya", username: "maya", email: "maya@example.com" }],
    itineraries: [
      { id: "t1", user_id: me, title: "lake weekend" },
      { id: "t2", user_id: someoneElse, title: "not mine" },
    ],
    activities: [{ id: "a1", itinerary_id: "t1", title: "swim" }, { id: "a2", itinerary_id: "t2", title: "nope" }],
    packing_items: [{ id: "p1", itinerary_id: "t1", name: "towel" }],
    expenses: [{ id: "e1", itinerary_id: "t1", amount: 40 }],
    comments: [{ id: "c1", user_id: me, content: "so in" }, { id: "c2", user_id: someoneElse, content: "x" }],
    saved_itineraries: [{ id: "s1", user_id: me, itinerary_id: "t2" }],
    notifications: [{ id: "n1", user_id: me }],
    user_behavior: [],
  })
})

describe("download your data", () => {
  it("refuses a logged-out request", async () => {
    signedIn = null
    const res = await GET(new Request("https://tinerary.com/api/user/export-data"))
    expect(res.status).toBe(401)
  })

  it("returns a json file of the person's own profile, plans and activity", async () => {
    const res = await GET(new Request("https://tinerary.com/api/user/export-data"))
    expect(res.status).toBe(200)
    expect(res.headers.get("content-disposition")).toMatch(/attachment; filename="tinerary-data-export-\d{4}-\d{2}-\d{2}\.json"/)
    const body = await res.json()
    expect(body.profile.username).toBe("maya")
    expect(body.itineraries.map((t: any) => t.title)).toEqual(["lake weekend"])
    expect(body.itineraries[0].activities.map((a: any) => a.title)).toEqual(["swim"])
    expect(body.itineraries[0].packing_items).toHaveLength(1)
    expect(body.itineraries[0].expenses).toHaveLength(1)
    expect(body.comments.map((c: any) => c.id)).toEqual(["c1"])
    expect(body.saved_itineraries).toHaveLength(1)
    expect(body.notifications).toHaveLength(1)
    expect(body.behavior).toBeNull()
  })

  it("reads the profile from the caller's own view", async () => {
    await GET(new Request("https://tinerary.com/api/user/export-data"))
    expect(asked).toContain("my_profile")
    expect(asked).not.toContain("profiles")
  })
})
