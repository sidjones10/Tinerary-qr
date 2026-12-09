-- ============================================================================
-- 083: Limit which profile columns the browser can read
-- ============================================================================
--
-- "Anyone can view profiles" is USING (true), and both browser roles held
-- SELECT on every column. Confirmed by querying as `anon` on 2026-12-09: a
-- logged-out visitor could read all 27 profiles in full, including email,
-- phone, date of birth, and whether an account belongs to a minor.
--
-- Profile rows stay visible: names, avatars and bios are shown all over the
-- app, to visitors too. What changes is the columns. Postgres checks column
-- privileges before RLS, so this holds whatever the policies say.
--
-- APPLY ONLY AFTER the app no longer selects private columns from the
-- browser (same PR as this file). A query that names a column outside the
-- grant, or `*`, fails with "permission denied", and so does any query on
-- another table that embeds profiles with such a column.
--
-- The rest of the row is reached through the views from 082:
--   my_profile      the caller's own row
--   admin_profiles  every row, for admins
-- or with the service role on the server, which is unaffected.
--
-- is_admin and role stay readable because RLS policies on other tables look
-- them up as the calling user to decide whether that user is an admin.
--
-- Keep the column list in step with lib/profile-columns.ts; a test compares
-- the two.
-- ============================================================================

REVOKE SELECT ON profiles FROM anon, authenticated;

GRANT SELECT (id, name, username, avatar_url, avatar_path, bio, location, website, followers_count, following_count, is_verified, tier, account_tier, is_admin, role, created_at, updated_at)
  ON profiles TO anon, authenticated;

-- A logged-out visitor has no profile to edit, and nothing may empty the table.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON profiles FROM anon;
REVOKE TRUNCATE ON profiles FROM authenticated;
