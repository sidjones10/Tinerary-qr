-- ============================================================================
-- 080: Stop the browser from writing to itinerary_reminders
-- ============================================================================
--
-- Read from pg_policies on 2026-12-08. "Service can insert reminders" was
-- created FOR INSERT, TO public, WITH CHECK (true). `public` includes `anon`,
-- the key that ships inside the browser bundle, so anyone could insert rows.
--
-- This table is the cron's "already sent" ledger: a row for
-- (itinerary, user, reminder type) makes the cron skip that reminder. An
-- inserted row therefore silently suppresses someone's reminder.
--
-- Only lib/reminder-service.ts writes here, through the service-role key,
-- which bypasses RLS. A policy is never what grants it access, so the correct
-- state is no write policy at all. Signed-in users keep read access to their
-- own rows through "Users can view their own reminders".
-- ============================================================================

DROP POLICY IF EXISTS "Service can insert reminders" ON itinerary_reminders;

-- Table privileges were granted wholesale to both browser roles, including
-- TRUNCATE, which RLS does not cover. Leave only what a policy backs.
REVOKE ALL ON itinerary_reminders FROM anon, authenticated;
GRANT SELECT ON itinerary_reminders TO authenticated;
