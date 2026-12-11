/**
 * Story 80: every admin number comes from admin_metrics() (migration 116).
 * Runs the migration in a real Postgres (PGlite) and checks the counts.
 */
import { readFileSync } from "node:fs"
import { PGlite } from "@electric-sql/pglite"
import { beforeAll, describe, expect, it } from "vitest"
import { metricMap, weekColumns, type MetricRow, type WeeklyMetricRow } from "@/lib/admin-metrics"

const SCHEMA = `
CREATE ROLE anon; CREATE ROLE authenticated;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE TABLE profiles (
  id uuid PRIMARY KEY, name text, username text, email text,
  is_admin boolean DEFAULT false, role text DEFAULT 'user', created_at timestamptz DEFAULT now()
);
CREATE FUNCTION is_admin(user_uuid uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM profiles WHERE id = user_uuid AND (is_admin OR role = 'admin')) $$;
CREATE TABLE itineraries (
  id uuid PRIMARY KEY, user_id uuid, title text, is_public boolean DEFAULT false,
  show_on_discover boolean DEFAULT false, stolen_from_id uuid, created_at timestamptz DEFAULT now()
);
CREATE FUNCTION itinerary_is_shareable(p uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
CREATE TABLE growth_events (
  id bigint generated always as identity primary key, event_type text not null,
  itinerary_id uuid, user_id uuid, visitor_id uuid, created_at timestamptz not null default now()
);
CREATE TABLE admin_audit_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_id uuid, action text, target_id text, metadata jsonb, created_at timestamptz DEFAULT now());
CREATE TABLE email_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), status text, bounced_at timestamptz);
`

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const ADMIN = id(1)
const REAL = id(2)
const QA = id(3)
const NEW_REAL = id(4)

// Wednesday 10 Dec 2026, noon in San Antonio. This week starts Mon 8 Dec.
const NOW = "2026-12-10T18:00:00Z"
const LAST_WEEK = "2026-12-03T18:00:00Z"
const TWO_WEEKS_AGO = "2026-11-25T18:00:00Z"

let db: PGlite

const asAdmin = () => db.query(`SELECT set_config('test.uid', $1, false)`, [ADMIN])

async function metrics(from: string, to: string, include = false) {
  await asAdmin()
  const rows = (await db.query<MetricRow>(`SELECT * FROM admin_metrics($1::timestamptz, $2::timestamptz, $3)`, [from, to, include])).rows
  return metricMap(rows)
}

beforeAll(async () => {
  db = new PGlite()
  await db.exec(SCHEMA)
  await db.query(
    `INSERT INTO profiles (id, name, username, email, is_admin, role, created_at) VALUES
     ($1, 'sid', 'sid', 'sid@example.com', true, 'admin', '2026-01-01'),
     ($2, 'maya', 'maya', 'maya@example.com', false, 'user', $5),
     ($3, 'qa', 'qa-test-dani', 'qa-test-dani@tinerary.invalid', false, 'user', $6),
     ($4, 'jo', 'jo', 'jo@example.com', false, 'user', $7)`,
    [ADMIN, REAL, QA, NEW_REAL, LAST_WEEK, LAST_WEEK, NOW],
  )
  // Plans. The QA account has six (like production), none listed on discover.
  for (let i = 0; i < 6; i++) {
    await db.query(`INSERT INTO itineraries (id, user_id, title, is_public, show_on_discover, created_at) VALUES ($1, $2, 'qa plan', true, false, $3)`, [id(100 + i), QA, LAST_WEEK])
  }
  await db.query(`INSERT INTO itineraries (id, user_id, title, is_public, show_on_discover, created_at) VALUES ($1, $2, 'maya trip', true, true, $3)`, [id(200), REAL, LAST_WEEK])
  await db.query(`INSERT INTO itineraries (id, user_id, title, is_public, show_on_discover, created_at) VALUES ($1, $2, 'maya private', false, false, $3)`, [id(201), REAL, LAST_WEEK])
  await db.query(`INSERT INTO itineraries (id, user_id, title, is_public, show_on_discover, created_at) VALUES ($1, $2, 'sid trip', true, true, $3)`, [id(300), ADMIN, LAST_WEEK])
  await db.query(`INSERT INTO itineraries (id, user_id, title, is_public, show_on_discover, stolen_from_id, created_at) VALUES ($1, $2, 'jo copy', false, false, $3, $4)`, [id(400), NEW_REAL, id(200), NOW])

  await db.exec(readFileSync("supabase/migrations/116_admin_numbers.sql", "utf8"))

  // Growth events, after the migration so via_share_link exists.
  const ev = (type: string, trip: string, user: string | null, at: string, via: boolean | null = null) =>
    db.query(`INSERT INTO growth_events (event_type, itinerary_id, user_id, created_at, via_share_link) VALUES ($1, $2, $3, $4, $5)`, [type, trip, user, at, via])
  await ev("share_tapped", id(200), REAL, LAST_WEEK)
  await ev("share_tapped", id(300), ADMIN, LAST_WEEK) // staff: left out
  await ev("share_tapped", id(100), QA, LAST_WEEK) // test: left out
  await ev("link_opened_logged_out", id(200), null, LAST_WEEK, true)
  await ev("link_opened_logged_out", id(200), null, LAST_WEEK, false) // from discover: not a shared-link open
  await ev("link_opened_logged_out", id(200), null, LAST_WEEK, null) // before the column: counted
  await ev("link_opened_logged_out", id(300), null, LAST_WEEK, true) // Sid's plan, real friend: counted
  await ev("link_opened_logged_out", id(100), null, LAST_WEEK, true) // QA plan: left out
  await ev("guest_rsvp", id(200), null, LAST_WEEK)
  await ev("guest_rsvp", id(101), null, LAST_WEEK) // QA plan: left out
  await ev("trip_stolen", id(200), NEW_REAL, NOW)
  await ev("share_tapped", id(200), REAL, TWO_WEEKS_AGO)
})

describe("migration 116 flags test accounts", () => {
  it("marks the QA addresses as test accounts", async () => {
    const rows = (await db.query<{ id: string }>(`SELECT id FROM profiles WHERE is_test_account`)).rows
    expect(rows.map((r) => r.id)).toEqual([QA])
  })

  it("lists who is left out and why", async () => {
    await asAdmin()
    const rows = (await db.query<{ user_id: string; reason: string }>(`SELECT user_id, reason FROM admin_excluded_accounts()`)).rows
    expect(rows).toEqual([
      { user_id: ADMIN, reason: "staff" },
      { user_id: QA, reason: "test" },
    ])
  })
})

describe("admin_metrics", () => {
  it("counts last week by the definitions, leaving out test and staff", async () => {
    const m = await metrics("2026-11-30T06:00:00Z", "2026-12-07T06:00:00Z")
    expect(m.signups).toBe(1) // maya; the QA account is left out
    expect(m.people_made_plan).toBe(1) // maya; QA and sid left out
    expect(m.links_shared).toBe(1)
    expect(m.shared_link_opens).toBe(3) // shared + unmarked old one + sid's real friend
    expect(m.guest_answers).toBe(1)
    expect(m.steals).toBe(0)
    expect(m.public_plans_added).toBe(1) // maya trip
  })

  it("counts everyone when asked", async () => {
    const m = await metrics("2026-11-30T06:00:00Z", "2026-12-07T06:00:00Z", true)
    expect(m.signups).toBe(2)
    expect(m.people_made_plan).toBe(3)
    expect(m.links_shared).toBe(3)
    expect(m.shared_link_opens).toBe(4)
    expect(m.guest_answers).toBe(2)
    expect(m.public_plans_added).toBe(2)
  })

  it("a shorter period gives different numbers (the 7-day filter changes something)", async () => {
    const week = await metrics("2026-12-03T18:00:00Z", NOW)
    const ninety = await metrics("2026-09-11T18:00:00Z", NOW)
    expect(week.links_shared).toBe(1)
    expect(ninety.links_shared).toBe(2)
  })

  it("a stolen copy counts as a steal, not as making a plan", async () => {
    const m = await metrics("2026-12-07T06:00:00Z", "2026-12-14T06:00:00Z")
    expect(m.steals).toBe(1)
    expect(m.signups).toBe(1)
    expect(m.people_made_plan).toBe(0)
  })

  it("all-time totals use the same rules", async () => {
    const m = await metrics("-infinity", "infinity")
    expect(m.people_total).toBe(2)
    expect(m.plans_total).toBe(3)
    expect(m.public_plans_total).toBe(1)
  })

  it("refuses anyone who is not an admin", async () => {
    await db.query(`SELECT set_config('test.uid', $1, false)`, [REAL])
    await expect(db.query(`SELECT * FROM admin_metrics('-infinity', 'infinity', false)`)).rejects.toThrow(/admins only/)
  })
})

describe("admin_people_plan_counts", () => {
  it("gives the dashboard and the profile the same two numbers", async () => {
    await asAdmin()
    const rows = (
      await db.query<{ user_id: string; plans: number; public_plans: number; is_excluded: boolean }>(
        `SELECT * FROM admin_people_plan_counts($1::uuid[])`,
        [[QA, REAL]],
      )
    ).rows
    // "6 plans" and "0 public" are both true for the QA account: its profile shows 0.
    expect(rows.map((r) => [r.user_id, Number(r.plans), Number(r.public_plans), r.is_excluded])).toEqual([
      [QA, 6, 0, true],
      [REAL, 2, 1, false],
    ])
  })
})

describe("admin_weekly_report", () => {
  it("returns this week and the two full weeks before it, Monday to Sunday", async () => {
    await asAdmin()
    const rows = (await db.query<WeeklyMetricRow>(`SELECT week_start::text, metric, value FROM admin_weekly_report(2, false, $1::timestamptz)`, [NOW])).rows
    const weeks = weekColumns(rows)
    expect(weeks.map((w) => w.weekStart)).toEqual(["2026-12-07", "2026-11-30", "2026-11-23"])
    expect(weeks[1].values.signups).toBe(1)
    expect(weeks[1].values.links_shared).toBe(1)
    expect(weeks[2].values.links_shared).toBe(1)
    expect(weeks[0].values.steals).toBe(1)
  })
})

describe("test flag", () => {
  it("only an admin can set it, and it is audit logged", async () => {
    await asAdmin()
    await db.query(`SELECT admin_set_test_account($1, true)`, [NEW_REAL])
    const flag = (await db.query<{ is_test_account: boolean }>(`SELECT is_test_account FROM profiles WHERE id = $1`, [NEW_REAL])).rows[0]
    expect(flag.is_test_account).toBe(true)
    const log = (await db.query<{ action: string; target_id: string }>(`SELECT action, target_id FROM admin_audit_logs`)).rows
    expect(log).toEqual([{ action: "test_account_set", target_id: NEW_REAL }])
    await db.query(`SELECT admin_set_test_account($1, false)`, [NEW_REAL])

    await db.query(`SELECT set_config('test.uid', $1, false)`, [REAL])
    await expect(db.query(`SELECT admin_set_test_account($1, true)`, [REAL])).rejects.toThrow(/admins only/)
  })
})

describe("log_growth_event", () => {
  it("marks whether a logged-out open came by the shared link", async () => {
    await db.query(`SELECT set_config('test.uid', '', false)`)
    await db.query(`SELECT log_growth_event('link_opened_logged_out', $1, $2, true)`, [id(200), id(900)])
    await db.query(`SELECT log_growth_event('link_opened_logged_out', $1, $2, false)`, [id(200), id(901)])
    await db.query(`SELECT log_growth_event('link_opened_logged_out', $1, $2)`, [id(200), id(902)])
    const rows = (
      await db.query<{ via_share_link: boolean }>(
        `SELECT via_share_link FROM growth_events WHERE visitor_id IN ($1, $2, $3) ORDER BY visitor_id`,
        [id(900), id(901), id(902)],
      )
    ).rows
    expect(rows.map((r) => r.via_share_link)).toEqual([true, false, false])
  })
})
