/**
 * Story 78: every dangerous admin button says what it will do.
 *
 * The confirm plans (what each dialog says), the typed-word rule, and the
 * server routes that check it again. Supabase and the audit log are faked,
 * so nothing here touches real data.
 */
import { readFileSync } from "node:fs"
import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  confirmReady,
  planDeleteTrip,
  planDeleteUser,
  planHideFromDiscover,
  planMakeAdmin,
  planRemoveAdmin,
  planResetUser,
  planUnhideFromDiscover,
  typedMatches,
  userConfirmWord,
  userMenuFor,
} from "@/lib/admin-actions"

const COUNTS = { plans: 6, comments: 2, saves: 1, activity: 40, alerts: 3 }
const TRIP_COUNTS = { stops: 5, answers: 4, comments: 0, photos: 2, expenses: 1, packing: 0, saves: 3, copies: 1 }
const maya = { id: "u1", name: "Maya", username: "maya_r", is_admin: false }

describe("the user menu", () => {
  it("hides make admin for someone who is already an admin, and offers remove admin", () => {
    expect(userMenuFor({ ...maya, is_admin: true }, "me")).toMatchObject({ makeAdmin: false, removeAdmin: true })
    expect(userMenuFor({ ...maya, role: "admin" }, "me")).toMatchObject({ makeAdmin: false, removeAdmin: true })
    expect(userMenuFor(maya, "me")).toMatchObject({ makeAdmin: true, removeAdmin: false })
  })
  it("never offers to remove your own admin, reset or delete yourself", () => {
    expect(userMenuFor({ ...maya, id: "me", is_admin: true }, "me")).toEqual({ makeAdmin: false, removeAdmin: false, reset: false, delete: false })
  })
})

describe("each confirm names the target, lists what changes and says if it can be undone", () => {
  const plans = [
    planMakeAdmin(maya),
    planRemoveAdmin({ ...maya, is_admin: true }),
    planResetUser(maya, COUNTS),
    planDeleteUser(maya, COUNTS),
    planDeleteTrip({ id: "t1", title: "Austin Weekend", kind: "trip" }, TRIP_COUNTS),
    planHideFromDiscover({ id: "t1", title: "Austin Weekend", kind: "trip" }),
    planUnhideFromDiscover({ id: "t1", title: "Austin Weekend", kind: "trip" }),
  ]
  it.each(plans.map((p) => [p.kind, p] as const))("%s", (_kind, plan) => {
    expect(plan.title).toContain(plan.target)
    expect(plan.changes.length).toBeGreaterThan(0)
    expect(plan.undo).toMatch(plan.undoable ? /^you can undo this/ : /can't be undone/)
  })

  it("user deletes and resets say how much goes, from real counts", () => {
    const del = planDeleteUser(maya, COUNTS).changes.join("\n")
    expect(del).toContain("6 trips and events they made")
    expect(del).toContain("2 comments")
    expect(del).toContain("3 alerts")
    expect(planResetUser(maya, COUNTS).keeps.join(" ")).toContain("sign-in")
  })

  it("a count that couldn't be read is left out rather than guessed", () => {
    const del = planDeleteUser(maya, { ...COUNTS, plans: null }).changes.join("\n")
    expect(del).toContain("deletes trips and events they made")
    expect(del).not.toMatch(/null|undefined|NaN/)
  })

  it("trip delete lists what is on the trip and keeps stolen copies", () => {
    const plan = planDeleteTrip({ id: "t1", title: "Austin Weekend", kind: "trip" }, TRIP_COUNTS)
    expect(plan.changes.join("\n")).toContain("5 stops")
    expect(plan.changes.join("\n")).toContain("4 answers")
    expect(plan.keeps.join("\n")).toContain("1 copy")
  })

  it("deletes and resets need the username or title typed; admin changes and hides don't", () => {
    expect(planDeleteUser(maya, COUNTS).typeToConfirm).toBe("maya_r")
    expect(planResetUser(maya, COUNTS).typeToConfirm).toBe("maya_r")
    expect(planDeleteTrip({ id: "t1", title: "Austin Weekend" }, TRIP_COUNTS).typeToConfirm).toBe("Austin Weekend")
    expect(planMakeAdmin(maya).typeToConfirm).toBeNull()
    expect(planHideFromDiscover({ id: "t1", title: "x" }).typeToConfirm).toBeNull()
  })

  it("hiding needs a reason and keeps the owner's own setting", () => {
    const plan = planHideFromDiscover({ id: "t1", title: "Austin Weekend" })
    expect(plan.needsReason).toBe(true)
    expect(plan.keeps.join(" ")).toContain("public or private setting")
    expect(confirmReady(plan, "", "")).toBe(false)
    expect(confirmReady(plan, "", "   ")).toBe(false)
    expect(confirmReady(plan, "", "spam links")).toBe(true)
  })
})

describe("the typed word", () => {
  it("is the username, else the name, else 'delete'", () => {
    expect(userConfirmWord(maya)).toBe("maya_r")
    expect(userConfirmWord({ id: "x", name: "Dani" })).toBe("Dani")
    expect(userConfirmWord({ id: "x" })).toBe("delete")
  })
  it("ignores case, outside spaces and a leading @, nothing else", () => {
    expect(typedMatches(" @Maya_R ", "maya_r")).toBe(true)
    expect(typedMatches("austin  weekend", "Austin Weekend")).toBe(true)
    expect(typedMatches("maya", "maya_r")).toBe(false)
    expect(typedMatches("", "")).toBe(false)
    expect(typedMatches(undefined, "maya_r")).toBe(false)
  })
  it("the button stays off until it matches", () => {
    const plan = planDeleteUser(maya, COUNTS)
    expect(confirmReady(plan, "", "")).toBe(false)
    expect(confirmReady(plan, "maya", "")).toBe(false)
    expect(confirmReady(plan, "maya_r", "")).toBe(true)
  })
})

// ── server routes, with a fake database ──────────────────────────────────
type Row = Record<string, any>
let tables: Record<string, Row[]>
const audit: Row[] = []
let me = { id: "admin-1", email: "a@example.com" }

function fakeClient() {
  return {
    from(name: string) {
      const rows = (tables[name] ??= [])
      const filters: Array<(r: Row) => boolean> = []
      let op: "select" | "update" | "delete" | "insert" = "select"
      let patch: Row = {}
      let head = false
      const q: any = {
        select(_c?: string, o?: { head?: boolean }) {
          head = !!o?.head
          return q
        },
        eq(c: string, v: unknown) {
          filters.push((r) => r[c] === v)
          return q
        },
        is(c: string, v: unknown) {
          filters.push((r) => (r[c] ?? null) === v)
          return q
        },
        update(p: Row) {
          op = "update"
          patch = p
          return q
        },
        delete() {
          op = "delete"
          return q
        },
        insert(p: Row) {
          op = "insert"
          rows.push({ ...p })
          return q
        },
        maybeSingle() {
          const hit = rows.filter((r) => filters.every((f) => f(r)))
          return Promise.resolve({ data: hit[0] ? { ...hit[0] } : null, error: null })
        },
        then(resolve: (v: unknown) => void) {
          const hit = rows.filter((r) => filters.every((f) => f(r)))
          if (op === "update") hit.forEach((r) => Object.assign(r, patch))
          if (op === "delete") tables[name] = rows.filter((r) => !hit.includes(r))
          resolve({ data: op === "select" && !head ? hit : null, count: hit.length, error: null })
        },
      }
      return q
    },
  }
}

vi.mock("@/lib/auth/require-admin", () => ({
  requireAdmin: async () => ({ ok: true, user: me, adminClient: fakeClient() }),
}))
vi.mock("@/lib/audit-log", () => ({
  writeAuditLog: vi.fn(async (e: Row) => {
    audit.push(e)
  }),
}))
vi.mock("@/lib/rate-limit", () => ({ getClientIp: () => "1.2.3.4" }))

const req = (body: unknown) => new Request("http://x", { method: "POST", body: JSON.stringify(body) })
const params = (id: string) => ({ params: Promise.resolve({ id }) })

beforeEach(() => {
  audit.length = 0
  me = { id: "admin-1", email: "a@example.com" }
  tables = {
    profiles: [
      { id: "admin-1", name: "Sid", username: "sid", is_admin: true, role: "admin" },
      { id: "u1", name: "Maya", username: "maya_r", is_admin: false, role: "user", bio: "hi" },
    ],
    itineraries: [
      { id: "t1", title: "Austin Weekend", kind: "trip", user_id: "u1", is_public: true, show_on_discover: true, is_featured: true, hidden_from_discover: false },
      { id: "t2", title: "Other", kind: "event", user_id: "admin-1", is_public: true, show_on_discover: true },
    ],
    activities: [{ id: "a1", itinerary_id: "t1" }],
    comments: [{ id: "c1", user_id: "u1", itinerary_id: "t2" }],
    discover_hides: [],
  }
})

describe("make admin / remove admin", () => {
  it("makes someone an admin and logs before and after", async () => {
    const { POST } = await import("@/app/api/admin/users/[id]/admin/route")
    const res = await POST(req({ admin: true }), params("u1"))
    expect(res.status).toBe(200)
    expect(tables.profiles[1]).toMatchObject({ is_admin: true, role: "admin" })
    expect(audit[0]).toMatchObject({ action: "admin_granted", target_id: "u1", metadata: { target_type: "user", target_label: "@maya_r", before: { is_admin: false }, after: { is_admin: true } } })
  })
  it("won't make an admin of someone who already is one", async () => {
    tables.profiles[1].is_admin = true
    const { POST } = await import("@/app/api/admin/users/[id]/admin/route")
    expect((await POST(req({ admin: true }), params("u1"))).status).toBe(409)
    expect(audit).toHaveLength(0)
  })
  it("won't remove your own admin", async () => {
    const { POST } = await import("@/app/api/admin/users/[id]/admin/route")
    expect((await POST(req({ admin: false }), params("admin-1"))).status).toBe(400)
    expect(tables.profiles[0].is_admin).toBe(true)
  })
})

describe("reset account", () => {
  it("refuses without the username typed, and nothing is touched", async () => {
    const { POST } = await import("@/app/api/admin/users/[id]/reset/route")
    for (const confirm of [undefined, "", "maya"]) {
      expect((await POST(req({ confirm }), params("u1"))).status).toBe(400)
    }
    expect(tables.itineraries).toHaveLength(2)
    expect(tables.profiles[1].bio).toBe("hi")
    expect(audit).toHaveLength(0)
  })
  it("with the username typed, deletes what they made, clears the profile and logs counts", async () => {
    const { POST } = await import("@/app/api/admin/users/[id]/reset/route")
    const res = await POST(req({ confirm: "maya_r" }), params("u1"))
    expect(res.status).toBe(200)
    expect(tables.itineraries.map((t) => t.id)).toEqual(["t2"])
    expect(tables.comments).toHaveLength(0)
    expect(tables.profiles[1]).toMatchObject({ bio: null, name: "Maya", username: "maya_r" })
    expect(audit[0]).toMatchObject({ action: "user_reset", metadata: { removed: { plans: 1, comments: 1 } } })
  })
})

describe("delete a trip", () => {
  it("refuses without the title typed", async () => {
    const { DELETE } = await import("@/app/api/admin/itineraries/[id]/route")
    expect((await DELETE(req({ confirm: "austin" }), params("t1"))).status).toBe(400)
    expect(tables.itineraries).toHaveLength(2)
  })
  it("with the title typed, deletes it and logs it", async () => {
    const { DELETE } = await import("@/app/api/admin/itineraries/[id]/route")
    expect((await DELETE(req({ confirm: "austin weekend" }), params("t1"))).status).toBe(200)
    expect(tables.itineraries.map((t) => t.id)).toEqual(["t2"])
    expect(audit[0]).toMatchObject({ action: "trip_deleted", target_id: "t1", metadata: { target_label: "Austin Weekend", removed: { stops: 1 } } })
  })
})

describe("hide from discover", () => {
  it("needs a reason", async () => {
    const { POST } = await import("@/app/api/admin/itineraries/[id]/discover/route")
    expect((await POST(req({ hidden: true, reason: "  " }), params("t1"))).status).toBe(400)
    expect(tables.itineraries[0].hidden_from_discover).toBe(false)
  })
  it("hides without changing public/private or deleting, unfeatures, records the reason, and unhides", async () => {
    const { POST } = await import("@/app/api/admin/itineraries/[id]/discover/route")
    expect((await POST(req({ hidden: true, reason: "spam links in the stops" }), params("t1"))).status).toBe(200)
    expect(tables.itineraries[0]).toMatchObject({ hidden_from_discover: true, is_public: true, show_on_discover: true, is_featured: false })
    expect(tables.discover_hides[0]).toMatchObject({ itinerary_id: "t1", reason: "spam links in the stops", hidden_by: "admin-1" })
    expect(audit[0]).toMatchObject({ action: "trip_hidden_from_discover", metadata: { reason: "spam links in the stops" } })

    expect((await POST(req({ hidden: false }), params("t1"))).status).toBe(200)
    expect(tables.itineraries[0].hidden_from_discover).toBe(false)
    expect(tables.discover_hides[0].unhidden_by).toBe("admin-1")
    expect(audit[1]).toMatchObject({ action: "trip_unhidden_from_discover" })
  })
})

describe("the admin pages", () => {
  const src = (p: string) => readFileSync(p, "utf8")
  it("no longer offer make private", () => {
    expect(src("app/admin/itineraries/page.tsx")).not.toMatch(/make private/i)
    expect(src("app/admin/reports/page.tsx")).not.toMatch(/make private/i)
    expect(src("app/api/admin/reports/route.ts")).not.toContain("make_private")
  })
  it("use the shared confirm instead of the browser's confirm()", () => {
    for (const p of ["app/admin/itineraries/page.tsx", "app/admin/reports/page.tsx", "app/admin/users/page.tsx"]) {
      expect(src(p)).not.toMatch(/\bconfirm\(\s*"/)
      expect(src(p)).toContain("AdminConfirmDialog")
    }
  })
  it("settings have no single save-all", () => {
    expect(src("app/admin/settings/page.tsx")).not.toMatch(/handleSave\b|Save Changes/)
  })
})
