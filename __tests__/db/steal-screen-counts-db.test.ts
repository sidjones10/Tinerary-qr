import { readFileSync } from "node:fs"
import type { PGlite } from "@electric-sql/pglite"
import { beforeEach, describe, expect, it } from "vitest"
import { as, liveBefore, migrate, one } from "./harness"

/** Story 94 (migration 140), in a real Postgres: steal taps and finished screens are counted. */
const OWNER = "11111111-1111-4111-8111-111111111111"
const ADMIN = "99999999-9999-4999-8999-999999999999"
const PHONE_A = "aaaaaaaa-0000-4000-8000-000000000001"
const PHONE_B = "aaaaaaaa-0000-4000-8000-000000000002"

let db: PGlite
let plan: string

beforeEach(async () => {
  db = await liveBefore()
  await migrate(db)
  await db.exec(`
    CREATE TABLE growth_events (
      id bigint generated always as identity primary key,
      event_type text not null check (event_type in ('share_tapped','link_opened_logged_out','guest_rsvp','trip_saved','trip_stolen','signup_referred')),
      itinerary_id uuid, user_id uuid, visitor_id uuid, via_share_link boolean, created_at timestamptz not null default now()
    );
    CREATE OR REPLACE FUNCTION itinerary_is_shareable(p uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;
    CREATE FUNCTION is_admin(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT u = '${ADMIN}'::uuid $$;
    CREATE FUNCTION is_excluded_account(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
    CREATE FUNCTION is_test_plan(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM itineraries WHERE id = u AND title LIKE 'TEST%') $$;
    CREATE FUNCTION discover_view_metrics(a timestamptz, b timestamptz, c boolean) RETURNS TABLE (metric text, value bigint)
      LANGUAGE sql STABLE AS $$ SELECT 'discover_visits'::text, 0::bigint $$;
  `)
  await db.exec(readFileSync("supabase/migrations/140_steal_screen_counts.sql", "utf8"))
  plan = await makePlan("taco tuesday")
})

async function makePlan(title: string) {
  await as(db, OWNER)
  return (await one<{ id: string }>(db, "INSERT INTO itineraries (user_id, title, is_public, show_on_discover) VALUES ($1, $2, true, true) RETURNING id", [OWNER, title])).id
}

const tap = (trip: string, visitor: string) => db.query("SELECT log_growth_event('steal_tapped', $1, $2)", [trip, visitor])
const finish = (trip: string) => db.query("INSERT INTO growth_events (event_type, itinerary_id) VALUES ('steal_finished', $1)", [trip])

async function count(metric: string, includeTests = false) {
  await as(db, ADMIN)
  return Number((await one<{ value: string }>(db, "SELECT value FROM admin_metrics('-infinity', 'infinity', $1) WHERE metric = $2", [includeTests, metric])).value)
}

describe("migration 140", () => {
  it("counts a tap once per device, and the finished screens beside it", async () => {
    await as(db, null)
    await tap(plan, PHONE_A)
    await tap(plan, PHONE_A) // a refresh
    await tap(plan, PHONE_B)
    await finish(plan)
    expect(await count("steal_taps")).toBe(2)
    expect(await count("steal_screens_finished")).toBe(1)
    expect(await count("steals")).toBe(0)
  })

  it("doesn't count someone signed in, and leaves test plans out unless asked", async () => {
    await as(db, OWNER)
    await tap(plan, PHONE_A)
    expect(await count("steal_taps")).toBe(0)
    const test = await makePlan("TEST plan")
    await as(db, null)
    await tap(test, PHONE_B)
    expect(await count("steal_taps")).toBe(0)
    expect(await count("steal_taps", true)).toBe(1)
  })

  it("a browser can't claim a finished screen", async () => {
    await as(db, null)
    await db.query("SELECT log_growth_event('steal_finished', $1, $2)", [plan, PHONE_A])
    expect(await count("steal_screens_finished")).toBe(0)
  })
})
