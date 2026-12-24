import { readFileSync } from "node:fs"
import type { PGlite } from "@electric-sql/pglite"
import { beforeEach, describe, expect, it } from "vitest"
import { as, liveBefore, migrate, one } from "./harness"

/**
 * Story 92 (migration 140), run against real Postgres: a stolen copy is an
 * ordinary private plan, and an owner switching a public plan to private is
 * recorded so the admin pages can count it per week.
 */
const OWNER = "11111111-1111-4111-8111-111111111111"
const THIEF = "33333333-3333-4333-8333-333333333333"
const ADMIN = "99999999-9999-4999-8999-999999999999"

let db: PGlite

beforeEach(async () => {
  db = await liveBefore()
  await migrate(db)
  const area = readFileSync("supabase/migrations/123_stop_addresses.sql", "utf8").match(
    /create or replace function public\.stop_area[\s\S]*?\$\$;\n/i,
  )![0]
  await db.exec(area)
  await db.exec(readFileSync("supabase/migrations/135_steal_from_private.sql", "utf8"))
  await db.exec(`
    CREATE TABLE growth_events (
      id bigint generated always as identity primary key,
      event_type text not null check (event_type in ('share_tapped','link_opened_logged_out','guest_rsvp','trip_saved','trip_stolen','signup_referred')),
      itinerary_id uuid, user_id uuid, visitor_id uuid, via_share_link boolean, created_at timestamptz not null default now()
    );
    CREATE FUNCTION is_admin(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT u = '${ADMIN}'::uuid $$;
    CREATE FUNCTION is_excluded_account(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
    CREATE FUNCTION is_test_plan(u uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT false $$;
    CREATE FUNCTION discover_view_metrics(a timestamptz, b timestamptz, c boolean) RETURNS TABLE (metric text, value bigint)
      LANGUAGE sql STABLE AS $$ SELECT 'discover_visits'::text, 0::bigint $$;
  `)
  await db.exec(readFileSync("supabase/migrations/140_starts_private.sql", "utf8"))
})

async function plan(listed = true) {
  await as(db, OWNER)
  return (
    await one<{ id: string }>(
      db,
      "INSERT INTO itineraries (user_id, title, is_public, show_on_discover) VALUES ($1, 'taco tuesday', true, $2) RETURNING id",
      [OWNER, listed],
    )
  ).id
}
const flips = async () => (await db.query("SELECT itinerary_id, user_id FROM growth_events WHERE event_type = 'made_private'")).rows
const metric = async () => {
  await as(db, ADMIN)
  return Number(
    (await one<{ value: string }>(db, "SELECT value FROM admin_metrics('-infinity', 'infinity') WHERE metric = 'plans_made_private'")).value,
  )
}

describe("a stolen copy (story 92)", () => {
  it("is private like any other private plan: its link opens it, and discover doesn't list it", async () => {
    const id = await plan()
    await as(db, THIEF)
    const { copy } = await one<{ copy: string }>(db, "SELECT steal_itinerary($1) AS copy", [id])
    const row = await one<{ is_public: boolean; show_on_discover: boolean }>(db, "SELECT is_public, show_on_discover FROM itineraries WHERE id = $1", [copy])
    expect(row).toEqual({ is_public: true, show_on_discover: false })
  })
})

describe("public to private by the owner", () => {
  it("is recorded, and counted once per plan", async () => {
    const id = await plan()
    await db.query("UPDATE itineraries SET show_on_discover = false WHERE id = $1", [id])
    expect(await flips()).toEqual([{ itinerary_id: id, user_id: OWNER }])
    await as(db, OWNER)
    await db.query("UPDATE itineraries SET show_on_discover = true WHERE id = $1", [id])
    await db.query("UPDATE itineraries SET show_on_discover = false WHERE id = $1", [id])
    expect(await metric()).toBe(1)
  })

  it("other edits, private plans and going public are not", async () => {
    const listed = await plan()
    const hidden = await plan(false)
    await db.query("UPDATE itineraries SET title = 'new name' WHERE id = $1", [listed])
    await db.query("UPDATE itineraries SET title = 'new name' WHERE id = $1", [hidden])
    await db.query("UPDATE itineraries SET show_on_discover = true WHERE id = $1", [hidden])
    expect(await flips()).toEqual([])
  })

  it("someone else (an admin, a server job) taking it down is not the owner's choice", async () => {
    const id = await plan()
    await as(db, ADMIN)
    await db.query("UPDATE itineraries SET show_on_discover = false WHERE id = $1", [id])
    expect(await flips()).toEqual([])
  })
})
