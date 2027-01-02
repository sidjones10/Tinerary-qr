import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * Story 120, fix: only "remove" in the co-hosts box ends co-hosting. The two
 * older invitation routes write with the service role, so they must leave a
 * co-host's row alone themselves.
 */
type Row = Record<string, any>
let tables: Record<string, Row[]>
let me: string

function from(table: string) {
  const tests: ((r: Row) => boolean)[] = []
  let act: () => void = () => {}
  const hit = () => tables[table].filter((r) => tests.every((t) => t(r)))
  const q: any = {
    select: () => q,
    eq: (k: string, v: unknown) => (tests.push((r) => r[k] === v), q),
    delete: () => ((act = () => { const gone = hit(); tables[table] = tables[table].filter((r) => !gone.includes(r)) }), q),
    update: (v: Row) => ((act = () => hit().forEach((r) => Object.assign(r, v))), q),
    upsert: (v: Row, o: { ignoreDuplicates?: boolean }) => ((act = () => {
      const old = tables[table].find((r) => r.itinerary_id === v.itinerary_id && r.user_id === v.user_id)
      if (!old) tables[table].push(v)
      else if (!o.ignoreDuplicates) Object.assign(old, v)
    }), q),
    single: async () => ({ data: hit()[0] ? { ...hit()[0] } : null, error: null }),
    then: (ok: any, bad: any) => Promise.resolve().then(() => (act(), { data: null, error: null })).then(ok, bad),
  }
  return q
}
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ from, auth: { getUser: async () => ({ data: { user: { id: me } } }) } }),
  createServiceRoleClient: () => ({ from }),
}))
vi.mock("@/lib/notification-service", () => ({ createNotification: async () => ({}) }))

import { DELETE } from "@/app/api/invitations/[id]/route"
import { POST } from "@/app/api/invitations/[id]/respond/route"

const params = { params: Promise.resolve({ id: "inv" }) }
const answer = async (response: string) => {
  me = "irena"
  return POST({ json: async () => ({ response }) } as any, params)
}
const attendees = () => tables.itinerary_attendees.map((a) => a.role)

beforeEach(() => {
  me = "owner"
  tables = {
    profiles: [],
    itineraries: [{ id: "plan", user_id: "owner", title: "TEST" }],
    itinerary_invitations: [{ id: "inv", itinerary_id: "plan", inviter_id: "owner", invitee_id: "irena", status: "accepted" }],
    itinerary_attendees: [{ itinerary_id: "plan", user_id: "irena", role: "admin" }],
  }
})

describe("a co-host stays a co-host", () => {
  it("when the owner removes their invitation", async () => {
    expect((await DELETE({ url: "https://x.test/api/invitations/inv" } as any, params)).status).toBe(200)
    expect(tables.itinerary_invitations).toEqual([])
    expect(attendees()).toEqual(["admin"])
  })
  it("when they change their answer to can't, and back to in", async () => {
    expect((await answer("decline")).status).toBe(200)
    expect(attendees()).toEqual(["admin"])
    expect((await answer("accept")).status).toBe(200)
    expect(attendees()).toEqual(["admin"])
  })
})

it("anyone else still comes off the list", async () => {
  tables.itinerary_attendees[0].role = "member"
  await answer("decline")
  expect(attendees()).toEqual([])
})
