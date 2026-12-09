-- ============================================================================
-- 082: Stop strangers reading private trip content, and stop users editing
--      their own privileges
-- ============================================================================
--
-- Read from pg_policies on 2026-12-09 and confirmed by querying as `anon`:
-- a logged-out visitor could read all 43 activities, all 13 expenses and all
-- 10 packing items, including those on private trips, because each table
-- carried a SELECT policy with USING (true). Permissive policies are OR'ed,
-- so one `true` policy cancels every narrower one beside it.
--
-- Separately, "Users can update own profile" is USING (auth.uid() = id) with
-- no restriction on columns, and nothing guarded them. Any signed-in user
-- could set is_admin = true on their own row; admin routes then hand that
-- user a service-role client.
--
-- Part 083 (column-level read access on profiles) follows once the app no
-- longer selects private columns from the browser.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Who counts as part of a trip
--
-- Members of a private trip cannot see the itinerary row itself (only the
-- owner and cohosts can), so policies on its contents cannot rely on the
-- itinerary being visible. This answers "is the caller on this trip?" for
-- the caller only; it takes no user id, so it cannot be used to look up
-- anyone else's trips.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION is_itinerary_participant(p_itinerary_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $fn$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (
      SELECT 1 FROM itinerary_attendees a
      WHERE a.itinerary_id = p_itinerary_id AND a.user_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM itinerary_invitations i
      WHERE i.itinerary_id = p_itinerary_id AND i.invitee_id = auth.uid() AND i.status = 'accepted'
    )
  );
$fn$;

REVOKE ALL ON FUNCTION is_itinerary_participant(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION is_itinerary_participant(uuid) TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. activities
--
-- Drop "Anyone can view activities". The policies that remain already show
-- activities to whoever can see the itinerary (public, owner, shared,
-- cohost), and they read `itineraries` under its own RLS, so the profile
-- privacy rule there carries through. Participants are added so members of
-- a private trip keep its schedule.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Anyone can view activities" ON activities;

DROP POLICY IF EXISTS "Participants can view activities" ON activities;
CREATE POLICY "Participants can view activities" ON activities
  FOR SELECT TO authenticated
  USING (is_itinerary_participant(itinerary_id));

-- ---------------------------------------------------------------------------
-- 3. packing_items and expenses
--
-- Each trip has a sharing switch for these (packing_list_public,
-- expenses_public), enforced only in the UI until now.
-- can_access_private_content() already encodes the rule: owner, anyone on
-- the trip, or everyone when the switch is on. It is paired with "the caller
-- can see the itinerary or is on the trip", so a private trip with the
-- switch left on does not leak.
--
-- "Anyone can view expenses for public itineraries" also goes: it ignored
-- the switch.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Anyone can view packing items" ON packing_items;

DROP POLICY IF EXISTS "Packing items follow the trip sharing setting" ON packing_items;
CREATE POLICY "Packing items follow the trip sharing setting" ON packing_items
  FOR SELECT
  USING (
    can_access_private_content(auth.uid(), itinerary_id, 'packing')
    AND (
      is_itinerary_participant(itinerary_id)
      OR EXISTS (SELECT 1 FROM itineraries i WHERE i.id = packing_items.itinerary_id)
    )
  );

DROP POLICY IF EXISTS "Anyone can view expenses" ON expenses;
DROP POLICY IF EXISTS "Anyone can view expenses for public itineraries" ON expenses;

DROP POLICY IF EXISTS "Expenses follow the trip sharing setting" ON expenses;
CREATE POLICY "Expenses follow the trip sharing setting" ON expenses
  FOR SELECT
  USING (
    can_access_private_content(auth.uid(), itinerary_id, 'expenses')
    AND (
      is_itinerary_participant(itinerary_id)
      OR EXISTS (SELECT 1 FROM itineraries i WHERE i.id = expenses.itinerary_id)
    )
  );

-- ---------------------------------------------------------------------------
-- 4. expense_splits
--
-- Who owes what was readable by anyone for every public trip. A split is now
-- visible to the person it belongs to, and to whoever can see its expense.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Anyone can view splits for public itineraries" ON expense_splits;
DROP POLICY IF EXISTS "Users can view expense splits for their itineraries" ON expense_splits;

DROP POLICY IF EXISTS "Splits are viewable with their expense" ON expense_splits;
CREATE POLICY "Splits are viewable with their expense" ON expense_splits
  FOR SELECT
  USING (
    user_id = auth.uid()
    OR EXISTS (SELECT 1 FROM expenses e WHERE e.id = expense_splits.expense_id)
  );

-- ---------------------------------------------------------------------------
-- 5. profiles: columns a user may not change on their own row
--
-- Follows guard_itinerary_is_featured: a rejected change is put back rather
-- than raised, so a save that also edits ordinary fields still succeeds.
--
-- This function is deliberately SECURITY INVOKER. current_user is then the
-- role running the statement: `authenticated` or `anon` for a request from
-- the browser, `service_role` for the server, and the function owner inside
-- a SECURITY DEFINER function or trigger. Only the first two are restricted.
-- Admins editing from the admin pages are let through.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION guard_profile_privileged_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $fn$
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;

  IF is_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  NEW.id := OLD.id;
  NEW.email := OLD.email;
  NEW.is_admin := OLD.is_admin;
  NEW.role := OLD.role;
  NEW.is_verified := OLD.is_verified;
  NEW.is_suspended := OLD.is_suspended;
  NEW.suspended_at := OLD.suspended_at;
  NEW.suspended_reason := OLD.suspended_reason;
  NEW.tier := OLD.tier;
  NEW.account_tier := OLD.account_tier;
  NEW.coin_balance := OLD.coin_balance;
  NEW.followers_count := OLD.followers_count;
  NEW.following_count := OLD.following_count;
  NEW.created_at := OLD.created_at;
  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS trg_guard_profile_privileged_columns ON profiles;
CREATE TRIGGER trg_guard_profile_privileged_columns
  BEFORE UPDATE ON profiles
  FOR EACH ROW EXECUTE FUNCTION guard_profile_privileged_columns();

-- ---------------------------------------------------------------------------
-- 6. Follower counts
--
-- user_follows carried two count triggers. update_follow_counts_trigger is
-- SECURITY DEFINER and correct. update_follower_counts_trigger ran as the
-- user, so RLS let it bump only that user's own row: following_count was
-- counted twice, followers_count once. Drop the duplicate and recount.
-- ---------------------------------------------------------------------------
DROP TRIGGER IF EXISTS update_follower_counts_trigger ON user_follows;

UPDATE profiles p
SET following_count = c.following, followers_count = c.followers
FROM (
  SELECT p2.id,
         (SELECT count(*) FROM user_follows f WHERE f.follower_id = p2.id) AS following,
         (SELECT count(*) FROM user_follows f WHERE f.following_id = p2.id) AS followers
  FROM profiles p2
) c
WHERE c.id = p.id
  AND (COALESCE(p.following_count, 0) <> c.following OR COALESCE(p.followers_count, 0) <> c.followers);

-- ---------------------------------------------------------------------------
-- 7. Views for reading private profile columns
--
-- 083 limits which profile columns the browser roles may select. These views
-- are the way back in for the two callers who should have the rest: a user
-- reading their own row, and an admin.
--
-- Both are owned by the migration role, so they read `profiles` with its
-- privileges while auth.uid() still resolves to the caller. security_barrier
-- stops a caller-supplied filter running before the row check. They are
-- read-only: writes go to `profiles`, where the guard above applies.
--
-- `SELECT *` is expanded when the view is created. A column added to
-- profiles later appears here only after these are re-created.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW my_profile WITH (security_barrier = true) AS
  SELECT * FROM profiles WHERE id = auth.uid();

CREATE OR REPLACE VIEW admin_profiles WITH (security_barrier = true) AS
  SELECT * FROM profiles WHERE is_admin(auth.uid());

REVOKE ALL ON my_profile, admin_profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON my_profile, admin_profiles TO authenticated;
