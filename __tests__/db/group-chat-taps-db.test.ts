import { readFileSync } from "node:fs"
import type { PGlite } from "@electric-sql/pglite"
import { beforeEach, describe, expect, it } from "vitest"
import { as, liveBefore, migrate, one } from "./harness"

/** Story 114 (migration 142), in a real Postgres: "send to the group chat" taps, by where the button was. */
const OWNER = "11111111-1111-4111-8111-111111111111"
const ADMIN = "99999999-9999-4999-8999-999999999999"
const PHONE_A = "aaaaaaaa-0000-4000-8000-000000000001"
const FRIEND = "22222222-2222-4222-8222-222222222222"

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
    CREATE OR REPLACE FUNCTION itinerary_is_shareable(p uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM itineraries WHERE id = p AND is_public) $$;
    CREATE FUNCTION is_admin(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT u = '${ADMIN}'::uuid $$;
    CREATE FUNCTION is_excluded_account(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
    CREATE FUNCTION is_test_plan(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM itineraries WHERE id = u AND title LIKE 'TEST%') $$;
    CREATE FUNCTION discover_view_metrics(a timestamptz, b timestamptz, c boolean) RETURNS TABLE (metric text, value bigint)
      LANGUAGE sql STABLE AS $$ SELECT 'discover_visits'::text, 0::bigint $$;
  `)
  await db.exec(readFileSync("supabase/migrations/140_steal_screen_counts.sql", "utf8"))
  await db.exec(readFileSync("supabase/migrations/142_group_chat_taps.sql", "utf8"))
  plan = await makePlan("taco tuesday")
})

async function makePlan(title: string) {
  await as(db, OWNER)
  return (await one<{ id: string }>(db, "INSERT INTO itineraries (user_id, title, is_public, show_on_discover) VALUES ($1, $2, true, true) RETURNING id", [OWNER, title])).id
}

const tap = (surface: string, trip: string | null) => db.query("SELECT log_group_chat_tap($1, $2, $3)", [surface, trip, PHONE_A])

async function count(metric: string, includeTests = false) {
  await as(db, ADMIN)
  return Number((await one<{ value: string }>(db, "SELECT value FROM admin_metrics('-infinity', 'infinity', $1) WHERE metric = $2", [includeTests, metric])).value)
}

describe("migration 142", () => {
  it("counts every tap, home and plan page apart, with or without a plan", async () => {
    await as(db, OWNER)
    await tap("home", null)
    await tap("home", plan)
    await tap("plan page", plan)
    await as(db, null) // a guest who only typed a first name
    await tap("plan page", plan)
    await tap("plan page", plan)
    expect(await count("group_chat_home")).toBe(2)
    expect(await count("group_chat_plan_page")).toBe(3)
    expect(await count("links_shared")).toBe(0)
  })

  it("ignores a surface it doesn't know, home signed out, and a plan page with no such plan", async () => {
    await as(db, OWNER)
    await tap("email", plan)
    await tap("plan page", null)
    await tap("plan page", FRIEND)
    await as(db, null)
    await tap("home", null)
    expect(await count("group_chat_home")).toBe(0)
    expect(await count("group_chat_plan_page")).toBe(0)
  })

  it("leaves test plans out unless asked", async () => {
    const test = await makePlan("TEST plan")
    await tap("plan page", test)
    expect(await count("group_chat_plan_page")).toBe(0)
    expect(await count("group_chat_plan_page", true)).toBe(1)
  })

  it("keeps the older counts and refuses the event through the old function", async () => {
    await as(db, null)
    await db.query("SELECT log_growth_event('steal_tapped', $1, $2)", [plan, PHONE_A])
    await db.query("SELECT log_growth_event('group_chat_tapped', $1, $2)", [plan, PHONE_A])
    expect(await count("steal_taps")).toBe(1)
    expect(await count("group_chat_plan_page")).toBe(0)
  })
})
