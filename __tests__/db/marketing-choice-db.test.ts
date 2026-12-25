/**
 * Story 115: migration 141 against a real Postgres (PGlite). One saved
 * answer, who can be emailed by answer, and the sign-up answers that used to
 * be lost.
 */
import { beforeAll, describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { PGlite } from "@electric-sql/pglite"

const sql = (file: string) => readFileSync(`supabase/migrations/${file}`, "utf8")
const id = (n: number) => `00000000-0000-0000-0000-0000000000${String(n).padStart(2, "0")}`
const [YES, NO, UNASKED, UNCONFIRMED, ADMIN, OLD_FORM, NEW_FORM, BAD_FORM] = [1, 2, 3, 4, 5, 6, 7, 8].map(id)

const m113 = sql("113_no_names_from_email.sql")
const before = [/CREATE OR REPLACE FUNCTION public\.is_from_email[\s\S]*?\n\$\$;/, /CREATE OR REPLACE FUNCTION public\.handle_new_user[\s\S]*?\n\$\$;/]
  .map((r) => r.exec(m113)![0])
  .join("\n")

let db: PGlite
const one = async (q: string, p: unknown[] = []) => (await db.query<Record<string, unknown>>(q, p)).rows[0]
const signUp = (user: string, meta: object, app: object = {}) =>
  db.query("insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data, email_confirmed_at) values ($1, $2, $3, $4, now())", [user, `${user.slice(-2)}@x.com`, meta, app])
const recipients = async (choice: string) =>
  (await db.query<{ id: string }>("select id from marketing_recipients($1)", [choice])).rows.map((r) => r.id)

beforeAll(async () => {
  db = new PGlite()
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb, raw_app_meta_data jsonb, email_confirmed_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    grant usage on schema auth to authenticated;
    create table profiles (
      id uuid primary key, email text, name text, username text, created_at timestamptz default now(), updated_at timestamptz,
      account_deleted_at timestamptz, deletion_scheduled_for timestamptz, is_admin boolean default false,
      date_of_birth date, tos_accepted_at timestamptz, tos_version text, privacy_policy_accepted_at timestamptz,
      privacy_policy_version text, data_processing_consent boolean, marketing_consent boolean default false
    );
    create table consent_records (id uuid default gen_random_uuid(), user_id uuid, consent_type text, consent_version text not null, consent_given boolean, created_at timestamptz default now());
    create function is_excluded_account(p uuid) returns boolean language sql stable as $$ select coalesce((select is_admin from profiles where id = p), false) $$;
    grant select, update on profiles to authenticated;
    ${before}
    create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();
  `)
  for (const u of [YES, NO, UNASKED, ADMIN]) await signUp(u, {})
  await signUp(UNCONFIRMED, {}, { email_unverified: true })
  await signUp(OLD_FORM, { signup: "form", date_of_birth: "2000-02-03", marketing: "yes", legal_version: "2.1.0" })
  await db.exec(`
    update profiles set is_admin = true where id = '${ADMIN}';
    update profiles set marketing_consent = true where id = '${YES}';
    insert into consent_records (user_id, consent_type, consent_version, consent_given) values
      ('${YES}', 'marketing', '1.0.0', true), ('${NO}', 'marketing', '1.0.0', false);
  `)
  await db.exec(sql("141_marketing_choice.sql"))
})

describe("before the migration", () => {
  it("the sign-up page's answers were not saved with the account", async () => {
    expect((await one("select date_of_birth from profiles where id = $1", [OLD_FORM])).date_of_birth).toBeNull()
  })
})

describe("one saved answer", () => {
  it("starts from the answers on record; everyone else is not asked", async () => {
    const { rows } = await db.query<{ id: string; marketing_choice: string }>("select id, marketing_choice from profiles order by id")
    expect(rows.map((r) => r.marketing_choice)).toEqual(["yes", "no", "not asked", "not asked", "not asked", "not asked"])
  })

  it("the one question reaches only confirmed people never asked; a yes moves them to the marketing list", async () => {
    expect(await recipients("not asked")).toEqual([UNASKED, OLD_FORM])
    expect(await recipients("yes")).toEqual([YES])

    await db.query("select set_marketing_choice($1, 'yes', '2.1.0')", [UNASKED])
    expect(await recipients("not asked")).toEqual([OLD_FORM])
    expect(await recipients("yes")).toEqual([YES, UNASKED])
    const row = await one("select marketing_consent, marketing_choice_version, marketing_choice_at from profiles where id = $1", [UNASKED])
    expect(row).toMatchObject({ marketing_consent: true, marketing_choice_version: "2.1.0" })
    expect(row.marketing_choice_at).toBeTruthy()
    expect((await one("select count(*)::int n from consent_records where user_id = $1", [UNASKED])).n).toBe(1)
  })

  it("nobody already asked is listed again", async () => {
    await db.query("update profiles set marketing_asked_at = now() where id = $1", [OLD_FORM])
    expect(await recipients("not asked")).toEqual([])
  })

  it("the old column stays in step both ways", async () => {
    await db.query("update profiles set marketing_consent = false where id = $1", [YES])
    expect((await one("select marketing_choice from profiles where id = $1", [YES])).marketing_choice).toBe("no")
  })

  it("a signed-in person changes only their own answer, and only through the function", async () => {
    await db.query("select set_config('test.uid', $1, false)", [NO])
    await db.exec("set role authenticated")
    await db.query("update profiles set marketing_choice = 'yes' where id = $1", [NO])
    expect((await one("select my_marketing_choice() c")).c).toBe("no")
    await db.query("select set_my_marketing_choice('yes', '2.1.0')")
    expect((await one("select my_marketing_choice() c")).c).toBe("yes")
    await expect(db.query("select set_marketing_choice($1, 'no', 'x')", [YES])).rejects.toThrow(/permission denied/)
    await expect(db.query("select * from marketing_recipients('yes')")).rejects.toThrow(/permission denied/)
    await db.exec("reset role")
  })
})

describe("the sign-up page", () => {
  it("saves the birth date, the terms and the marketing answer with the account", async () => {
    await signUp(NEW_FORM, { signup: "form", date_of_birth: "2000-02-03", marketing: "yes", legal_version: "2.1.0" })
    expect(await one("select date_of_birth::text d, tos_version, marketing_choice from profiles where id = $1", [NEW_FORM])).toEqual({ d: "2000-02-03", tos_version: "2.1.0", marketing_choice: "yes" })
    expect((await one("select count(*)::int n from consent_records where user_id = $1", [NEW_FORM])).n).toBe(4)
  })

  it("still makes the account when an answer is unreadable", async () => {
    await signUp(BAD_FORM, { signup: "form", date_of_birth: "not a date" })
    expect(await one("select marketing_choice from profiles where id = $1", [BAD_FORM])).toEqual({ marketing_choice: "not asked" })
  })
})
