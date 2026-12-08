-- ============================================================================
-- 079: Timezone for itineraries, and per-activity reminder tracking
-- ============================================================================
--
-- 1. itineraries.timezone
--
--    start_date is a DATE and time is "HH:MM" text, with no offset. The
--    reminder cron runs in UTC, so it read every trip as if it were in UTC:
--    an evening trip in the Americas was already "yesterday" by the time it
--    began, and timed reminders fired hours early. The itinerary now stores
--    the IANA timezone (e.g. "America/Chicago") its date and time were
--    entered in. NULL means unknown; the app falls back to its default zone.
--
-- 2. itinerary_reminders.activity_id
--
--    Migration 048 was meant to add this, but the live table (read from
--    information_schema on 2026-12-08) has no such column and still carries
--    the original UNIQUE (itinerary_id, user_id, reminder_type). Every
--    activity-reminder insert failed on the missing column, and the old
--    constraint would have allowed only one reminder of each type per trip
--    instead of one per activity. This repeats the relevant part of 048;
--    every statement is safe to re-run where 048 did apply.
-- ============================================================================

-- 1. Timezone the itinerary's date and time are expressed in
ALTER TABLE itineraries ADD COLUMN IF NOT EXISTS timezone TEXT;

COMMENT ON COLUMN itineraries.timezone IS
  'IANA timezone (e.g. America/Chicago) that start_date, end_date and time are expressed in. NULL = unknown.';

-- 2. Activity-level reminder tracking
ALTER TABLE itinerary_reminders
  ADD COLUMN IF NOT EXISTS activity_id UUID REFERENCES activities(id) ON DELETE CASCADE;

-- Replace the per-itinerary uniqueness with one that includes the activity.
-- Itinerary-level reminders (activity_id IS NULL) stay unique per type,
-- which is what the cron relies on to send each reminder only once. The new
-- index is created before the old constraint goes, so the table is never
-- without one while the cron keeps inserting.
CREATE UNIQUE INDEX IF NOT EXISTS idx_itinerary_reminders_unique
  ON itinerary_reminders (
    itinerary_id,
    user_id,
    reminder_type,
    COALESCE(activity_id, '00000000-0000-0000-0000-000000000000')
  );

ALTER TABLE itinerary_reminders
  DROP CONSTRAINT IF EXISTS itinerary_reminders_itinerary_id_user_id_reminder_type_key;

CREATE INDEX IF NOT EXISTS idx_itinerary_reminders_activity_id ON itinerary_reminders(activity_id);
CREATE INDEX IF NOT EXISTS idx_activities_start_time ON activities(start_time);
