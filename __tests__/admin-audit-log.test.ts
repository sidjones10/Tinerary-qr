/**
 * Story 79: the audit log records what admins do.
 *
 * Covers /api/admin/audit-log (the list behind the admin audit page, and the
 * few entries the admin pages report themselves: signing in to admin,
 * viewing a user, resetting an account) and lib/admin-audit (the one helper
 * every admin route writes through). Supabase is a small in-memory fake that
 * behaves like PostgREST where it matters: asking to embed a relation that
 * does not exist is an error, not an empty list.
 */
import { describe, it, expect, vi, beforeEach } from "vitest"

const ADMIN = { id: "aaaaaaaa-0000-4000-8000-000000000001", email: "sid@example.com" }
const OTHER_ADMIN = "aaaaaaaa-0000-4000-8000-000000000002"
let isAdmin = true
let failAuditReads = false

type Row = Record<string, any>
let auditRows: Row[]
let profiles: Row[]
const inserted: Row[] = []

function table(name: string) {
  const filters: Array<(r: Row) => boolean> = []
  let selectError: { message: string; code: string } | null = null
  let wantCount = false
  let head = false
  let from = 0
  let to = Infinity
  const q: any = {
    select: (cols = "*", opts?: { count?: string; head?: boolean }) => {
      // PostgREST refuses an embed it can't resolve (e.g. "admin:admin_id (...)"
      // when the table has no admin_id column and no such relation).
      if (/\w+\s*:\s*\w+\s*\(/.test(cols) || /\w+\s*\(/.test(cols)) {
        selectError = { code: "PGRST200", message: "Could not find a relationship in the schema cache" }
      }
      wantCount = opts?.count === "exact"
      head = !!opts?.head
      return q
    },
    eq: (col: string, val: unknown) => {
      filters.push((r) => r[col] === val)
      return q
    },
    in: (col: string, vals: unknown[]) => {
      filters.push((r) => vals.includes(r[col]))
      return q
    },
    order: () => q,
    limit: (n: number) => {
      to = Math.min(to, n - 1)
      return q
    },
    range: (a: number, b: number) => {
      from = a
      to = b
      return q
    },
    single: async () => ({ data: rows()[0] ?? null, error: null }),
    insert: async (row: Row) => {
      inserted.push(row)
      return { error: null }
    },
    update: () => {
      throw new Error("the audit route must never update an entry")
    },
    delete: () => {
      throw new Error("the audit route must never delete an entry")
    },
    then: (res: (v: unknown) => unknown) => {
      if (name === "admin_audit_logs" && failAuditReads) selectError = { code: "XX000", message: "boom" }
      if (selectError) return Promise.resolve({ data: null, error: selectError, count: null }).then(res)
      const all = rows()
      const sorted = name === "admin_audit_logs" ? [...all].sort((a, b) => (a.created_at < b.created_at ? 1 : -1)) : all
      return Promise.resolve({
        data: head ? null : sorted.slice(from, to + 1),
        error: null,
        count: wantCount ? all.length : null,
      }).then(res)
    },
  }
  function rows() {
    const src = name === "admin_audit_logs" ? auditRows : name === "profiles" ? profiles : []
    return src.filter((r) => filters.every((f) => f(r)))
  }
  return q
}

const adminClient = { from: (n: string) => table(n) }

vi.mock("@/lib/auth/require-admin", () => ({
  requireAdmin: vi.fn(async () =>
    isAdmin
      ? { ok: true, user: ADMIN, adminClient }
      : { ok: false, response: new Response(JSON.stringify({ error: "Admin access required" }), { status: 403 }) },
  ),
  getAdminClient: vi.fn(async () =>
    isAdmin ? { adminClient } : { error: new Response(JSON.stringify({ error: "Admin access required" }), { status: 403 }) },
  ),
}))

const written: Row[] = []
vi.mock("@/lib/audit-log", () => ({
  recordAuditLog: vi.fn(async (e: Row) => {
    written.push(e)
    return true
  }),
  writeAuditLog: vi.fn(async (e: Row) => {
    written.push(e)
  }),
}))

import * as route from "@/app/api/admin/audit-log/route"
import { ADMIN_ACTION_LABELS, actionLabel, logAdminAction, CLIENT_REPORTED_ACTIONS } from "@/lib/admin-audit"

function get(query = "") {
  return route.GET(new Request(`http://localhost/api/admin/audit-log${query}`) as any)
}
function post(body: unknown) {
  return (route as any).POST(
    new Request("http://localhost/api/admin/audit-log", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }) as any,
  )
}

beforeEach(() => {
  isAdmin = true
  written.length = 0
  inserted.length = 0
  profiles = [
    { id: ADMIN.id, name: "Sid", username: "sid" },
    { id: OTHER_ADMIN, name: "Dani", username: "dani" },
  ]
  // What production held on 11 Dec while the page said "No audit logs yet".
  auditRows = [
    { id: "1", actor_id: ADMIN.id, action: "delete_user", target_id: "u-1", metadata: {}, created_at: "2026-05-15T03:45:07Z" },
    { id: "2", actor_id: ADMIN.id, action: "send_email", target_id: null, metadata: { subject: "hi" }, created_at: "2026-03-10T21:22:36Z" },
    { id: "3", actor_id: OTHER_ADMIN, action: "bulk_email_test", target_id: null, metadata: {}, created_at: "2026-12-11T06:58:52Z" },
    { id: "4", actor_id: ADMIN.id, action: "bulk_email_dry_run", target_id: null, metadata: { count: 1 }, created_at: "2026-12-11T06:59:00Z" },
  ]
})

describe("audit log list", () => {
  it("shows the entries that exist (it used to say 'no audit logs yet')", async () => {
    const res = await get()
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.total).toBe(4)
    expect(body.logs.map((l: Row) => l.id)).toEqual(["4", "3", "1", "2"])
  })

  it("lists newest first and names who did it", async () => {
    const body = await (await get()).json()
    const times = body.logs.map((l: Row) => l.created_at)
    expect(times).toEqual([...times].sort().reverse())
    expect(body.logs[0].actor).toMatchObject({ id: ADMIN.id, name: "Sid", username: "sid" })
    expect(body.logs[1].actor).toMatchObject({ id: OTHER_ADMIN, name: "Dani" })
  })

  it("filters by person and by action", async () => {
    const byPerson = await (await get(`?actor=${OTHER_ADMIN}`)).json()
    expect(byPerson.logs.map((l: Row) => l.id)).toEqual(["3"])
    const byAction = await (await get("?action=delete_user")).json()
    expect(byAction.logs.map((l: Row) => l.id)).toEqual(["1"])
  })

  it("offers every person who has an entry, and every action, as filters", async () => {
    const body = await (await get()).json()
    expect(body.people.map((p: Row) => p.id).sort()).toEqual([ADMIN.id, OTHER_ADMIN].sort())
    expect(body.actions.map((a: Row) => a.action)).toEqual(expect.arrayContaining(["delete_user", "bulk_email_dry_run", "admin_granted", "trip_deleted"]))
  })

  it("says so when the log can't be read, instead of showing an empty log", async () => {
    failAuditReads = true
    try {
      const res = await get()
      expect(res.status).toBe(500)
    } finally {
      failAuditReads = false
    }
  })

  it("is admin only", async () => {
    isAdmin = false
    expect((await get()).status).toBe(403)
  })

  it("has no way to edit or delete an entry", () => {
    expect((route as any).PUT).toBeUndefined()
    expect((route as any).PATCH).toBeUndefined()
    expect((route as any).DELETE).toBeUndefined()
  })
})

describe("entries the admin pages report", () => {
  it("records signing in to admin as the signed-in admin", async () => {
    const res = await post({ action: "admin_sign_in" })
    expect(res.status).toBe(200)
    expect(written).toHaveLength(1)
    expect(written[0]).toMatchObject({ actor_id: ADMIN.id, action: "admin_sign_in" })
  })

  it("records viewing a user with the user as the target", async () => {
    await post({ action: "user_viewed", target: { type: "user", id: "u-9", label: "laurenm" } })
    expect(written[0]).toMatchObject({
      actor_id: ADMIN.id,
      action: "user_viewed",
      target_id: "u-9",
      metadata: expect.objectContaining({ target_type: "user", target_label: "laurenm" }),
    })
  })

  it("ignores an actor id sent by the page", async () => {
    await post({ action: "admin_sign_in", actorId: OTHER_ADMIN, actor_id: OTHER_ADMIN })
    expect(written[0].actor_id).toBe(ADMIN.id)
  })

  it("refuses actions a page can't report for itself", async () => {
    for (const action of ["admin_granted", "user_deleted", "bulk_email_send", "made_up"]) {
      const res = await post({ action })
      expect(res.status).toBe(400)
    }
    expect(written).toHaveLength(0)
  })

  it("is admin only", async () => {
    isAdmin = false
    expect((await post({ action: "admin_sign_in" })).status).toBe(403)
    expect(written).toHaveLength(0)
  })
})

describe("logAdminAction", () => {
  it("writes who, what, the target and before/after", async () => {
    const ok = await logAdminAction({
      actorId: ADMIN.id,
      action: "admin_granted",
      target: { type: "user", id: "u-2", label: "dani" },
      before: { is_admin: false },
      after: { is_admin: true },
    })
    expect(ok).toBe(true)
    expect(written[0]).toMatchObject({
      actor_id: ADMIN.id,
      action: "admin_granted",
      target_id: "u-2",
      metadata: { target_type: "user", target_label: "dani", before: { is_admin: false }, after: { is_admin: true } },
    })
  })

  it("has a plain label for every action story 79 lists", () => {
    for (const action of [
      "admin_sign_in",
      "user_viewed",
      "email_revealed",
      "user_edited",
      "user_reset",
      "user_deleted",
      "admin_granted",
      "admin_removed",
      "trip_hidden_from_discover",
      "trip_featured",
      "trip_deleted",
      "settings_changed",
      "bulk_email_dry_run",
      "bulk_email_send",
    ]) {
      expect(ADMIN_ACTION_LABELS[action as keyof typeof ADMIN_ACTION_LABELS]).toBeTruthy()
      expect(actionLabel(action)).toBe(actionLabel(action).toLowerCase())
    }
    expect(actionLabel("delete_user")).toBe(actionLabel("user_deleted"))
    expect(CLIENT_REPORTED_ACTIONS).not.toContain("admin_granted")
  })
})
