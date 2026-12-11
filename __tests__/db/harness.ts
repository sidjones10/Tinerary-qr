import { readFileSync } from "node:fs"
import { PGlite } from "@electric-sql/pglite"

/**
 * A real Postgres (PGlite, in memory) with just enough of Tinerary's schema
 * to run the link migrations as written, so tests exercise the SQL itself
 * rather than read it as text.
 *
 * auth.uid() reads a setting, so a test can act as anyone: `as(db, id)`.
 */
const BASE = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;

CREATE TABLE profiles (id uuid PRIMARY KEY, referred_by_event uuid, created_at timestamptz DEFAULT now());
CREATE TABLE itineraries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  title text, description text, start_date date, end_date date, location text,
  cover_image_url text, image_url text, currency text, theme text, font text, time text, timezone text,
  kind text DEFAULT 'trip', date_tbd boolean DEFAULT false,
  is_public boolean DEFAULT false, show_on_discover boolean DEFAULT false,
  stolen_from_id uuid, slug text UNIQUE,
  created_at timestamptz DEFAULT clock_timestamp(), updated_at timestamptz DEFAULT now()
);
CREATE TABLE activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid, user_id uuid, title text, description text,
  location text, start_time text, end_time text, type text, cost numeric, currency text, order_index int, day int, image_url text
);
CREATE TABLE itinerary_attendees (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid, user_id uuid, role text);
CREATE TABLE itinerary_invitations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), itinerary_id uuid, inviter_id uuid, invitee_id uuid, status text);

-- As live: a plan can be copied when it is public.
CREATE FUNCTION itinerary_is_shareable(p uuid) RETURNS boolean LANGUAGE sql STABLE AS
  $$ SELECT exists (SELECT 1 FROM itineraries WHERE id = p AND is_public) $$;
`

/** Only the CREATE FUNCTION statements of a migration (no triggers or backfills). */
function functionsOf(sql: string): string {
  return (sql.match(/CREATE OR REPLACE FUNCTION[\s\S]*?\$\$;\n/gi) ?? []).join("\n")
}

/**
 * The database as it is live before story 72: readable slugs for every plan.
 * Call `migrate(db)` to run 105 and its follow-up on top.
 */
export async function liveBefore(): Promise<PGlite> {
  const db = new PGlite()
  await db.exec(BASE)
  // 094: readable slugs, set on insert. (Its backfill and trigger are below.)
  await db.exec(functionsOf(readFileSync("supabase/migrations/094_trip_slugs.sql", "utf8")))
  await db.exec(`
    CREATE OR REPLACE FUNCTION public.set_trip_slug() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP = 'INSERT' THEN NEW.slug := generate_trip_slug(NEW.title, NEW.kind);
      ELSIF OLD.slug IS NOT NULL THEN NEW.slug := OLD.slug; END IF;
      RETURN NEW;
    END; $$;
    CREATE TRIGGER itineraries_set_slug BEFORE INSERT OR UPDATE ON itineraries
      FOR EACH ROW EXECUTE FUNCTION public.set_trip_slug();
  `)
  await db.exec(readFileSync("supabase/migrations/089_steal_keeps_type_and_date_tbd.sql", "utf8"))
  return db
}

export const LINK_MIGRATIONS = ["105_private_links.sql", "111_private_links_finish.sql"]

export async function migrate(db: PGlite): Promise<void> {
  for (const file of LINK_MIGRATIONS) await db.exec(readFileSync(`supabase/migrations/${file}`, "utf8"))
}

export async function as(db: PGlite, uid: string | null): Promise<void> {
  await db.query("SELECT set_config('test.uid', $1, false)", [uid ?? ""])
}

export async function one<T = Record<string, unknown>>(db: PGlite, sql: string, params: unknown[] = []): Promise<T> {
  const { rows } = await db.query<T>(sql, params)
  return rows[0]
}
