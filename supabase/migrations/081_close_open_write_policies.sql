-- ============================================================================
-- 081: Close the remaining open write policies, and two tables with no RLS
-- ============================================================================
--
-- Read from pg_policies and pg_class on 2026-12-08, following 078 and 080.
-- These policies were named for "the system" or "the service role" but were
-- created TO public with a `true` predicate. `public` includes `anon`, the
-- key that ships inside the browser bundle.
--
-- The service role bypasses RLS, and SECURITY DEFINER functions run as their
-- owner. Neither needs a policy, so every one of these was either a no-op or
-- a hole. For each table the callers were traced first; what the browser
-- legitimately does is kept, by a policy that says so.
--
-- Table privileges are granted wholesale to anon and authenticated on every
-- table here, including TRUNCATE, which RLS does not cover. Where a role has
-- no policy backing a privilege, the privilege is revoked too.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. notifications
--
-- "System can insert notifications": FOR INSERT, TO public, WITH CHECK (true).
-- Anyone on the internet could put a notification, with any title, text and
-- link, in front of any user.
--
-- The browser does create notifications for other users (follows, comments,
-- first post), always while signed in, so signed-in inserts stay. Every
-- link_url the app writes is a path on this site (all 1,666 existing rows
-- are), so the policy now requires that: a notification can no longer carry
-- a link to another site. Server routes use the service role and the like
-- and share triggers are SECURITY DEFINER; none of them depend on a policy.
--
-- Still open after this: a signed-in user can address a notification to any
-- other user. Closing that means creating cross-user notifications on the
-- server only.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "System can insert notifications" ON notifications;
DROP POLICY IF EXISTS "Authenticated users can insert notifications" ON notifications;

CREATE POLICY "Authenticated users can insert notifications" ON notifications
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() IS NOT NULL
    -- a site-relative path: "/" or "/x...", never "//host" or "/\host"
    AND (link_url IS NULL OR link_url ~ '^/([^/\\]|$)')
  );

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON notifications FROM anon;
REVOKE TRUNCATE ON notifications FROM authenticated;

-- ---------------------------------------------------------------------------
-- 2. itinerary_metrics
--
-- Five policies let anyone insert, update or delete any row:
--   "System can update metrics"            ALL     USING (true)
--   "Service role can insert metrics"      INSERT  WITH CHECK (true)
--   "System can insert itinerary metrics"  INSERT  WITH CHECK (true)
--   "Service role can update metrics"      UPDATE  USING (true)
--   "System can update itinerary metrics"  UPDATE  USING (true)
-- so like, view and save counts and the trending score could be set to
-- anything, for any itinerary, by anyone.
--
-- Every counter is maintained by a SECURITY DEFINER function or trigger
-- (increment_view_count, toggle_like, the saved_itineraries and comments
-- triggers), which need no policy. The one caller that relied on these was
-- updateTrendingScores, which ran from a cron route with the anon key; it
-- now uses the service role.
--
-- "Users can update own itinerary metrics" let an owner rewrite their own
-- counts. Nothing in the app updates metrics as the owner, so it goes too.
--
-- The browser does insert the initial row when a trip is created. That stays,
-- for the owner only, and only with every counter at zero.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "System can update metrics" ON itinerary_metrics;
DROP POLICY IF EXISTS "Service role can insert metrics" ON itinerary_metrics;
DROP POLICY IF EXISTS "System can insert itinerary metrics" ON itinerary_metrics;
DROP POLICY IF EXISTS "Service role can update metrics" ON itinerary_metrics;
DROP POLICY IF EXISTS "System can update itinerary metrics" ON itinerary_metrics;
DROP POLICY IF EXISTS "Users can update own itinerary metrics" ON itinerary_metrics;
DROP POLICY IF EXISTS "Users can insert itinerary metrics" ON itinerary_metrics;

CREATE POLICY "Owners can create zeroed itinerary metrics" ON itinerary_metrics
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM itineraries i
      WHERE i.id = itinerary_metrics.itinerary_id
        AND i.user_id = auth.uid()
    )
    AND COALESCE(view_count, 0) = 0
    AND COALESCE(save_count, 0) = 0
    AND COALESCE(share_count, 0) = 0
    AND COALESCE(like_count, 0) = 0
    AND COALESCE(comment_count, 0) = 0
    AND COALESCE(average_rating, 0) = 0
    AND COALESCE(trending_score, 0) = 0
  );

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON itinerary_metrics FROM anon;
REVOKE UPDATE, TRUNCATE ON itinerary_metrics FROM authenticated;

-- ---------------------------------------------------------------------------
-- 3. email_logs
--
-- "Service can insert email logs" and "Service can update email logs" were
-- open to public, so anyone could forge or rewrite the delivery log that the
-- admin communications page reads. Only lib/email-notifications.ts and the
-- Resend webhook write here, both with the service role. Admins keep their
-- read policy.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Service can insert email logs" ON email_logs;
DROP POLICY IF EXISTS "Service can update email logs" ON email_logs;

REVOKE ALL ON email_logs FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON email_logs FROM authenticated;

-- ---------------------------------------------------------------------------
-- 4. login_events
--
-- "Service can insert login events" was open to public, so anyone could
-- insert a login record for any user. The sign-in route writes these with
-- the service role. Users keep read and revoke on their own rows; admins
-- keep read.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Service can insert login events" ON login_events;

REVOKE ALL ON login_events FROM anon;
REVOKE INSERT, DELETE, TRUNCATE ON login_events FROM authenticated;

-- ---------------------------------------------------------------------------
-- 5. marketing_email_queue
--
-- "System can manage email queue": FOR ALL, TO public, USING (true). Anyone
-- could read, add to, edit or empty the queue. Nothing in the app reads or
-- writes this table directly; rows are added by
-- queue_location_marketing_email(), which is SECURITY DEFINER. Correct state
-- is zero policies.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "System can manage email queue" ON marketing_email_queue;

REVOKE ALL ON marketing_email_queue FROM anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. affiliate_clicks
--
-- RLS was off. Anyone could read every click, including visitor IP addresses
-- and user agents, and edit or delete them.
--
-- Clicks are recorded for any visitor, signed in or not, so insert stays
-- open. Reading is limited to the owner of the affiliate code, which is what
-- the earnings dashboard does. The admin referrals route uses the service
-- role.
-- ---------------------------------------------------------------------------
ALTER TABLE affiliate_clicks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone can record an affiliate click" ON affiliate_clicks;
CREATE POLICY "Anyone can record an affiliate click" ON affiliate_clicks
  FOR INSERT TO anon, authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "Link owners can view their clicks" ON affiliate_clicks;
CREATE POLICY "Link owners can view their clicks" ON affiliate_clicks
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM affiliate_links l
      WHERE l.affiliate_code = affiliate_clicks.affiliate_code
        AND l.user_id = auth.uid()
    )
  );

REVOKE SELECT, UPDATE, DELETE, TRUNCATE ON affiliate_clicks FROM anon;
REVOKE UPDATE, DELETE, TRUNCATE ON affiliate_clicks FROM authenticated;

-- ---------------------------------------------------------------------------
-- 7. template_purchases
--
-- RLS was off. Anyone could read every purchase or insert one for any buyer
-- at any price. Nothing in the app touches this table yet; purchases have to
-- be recorded on the server. Buyers may read their own.
-- ---------------------------------------------------------------------------
ALTER TABLE template_purchases ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Buyers can view own template purchases" ON template_purchases;
CREATE POLICY "Buyers can view own template purchases" ON template_purchases
  FOR SELECT TO authenticated
  USING (buyer_id = auth.uid());

REVOKE ALL ON template_purchases FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON template_purchases FROM authenticated;

-- ---------------------------------------------------------------------------
-- Reviewed and left as they are:
--   error_logs    "Anyone can insert error logs"    the browser error reporter
--   founders_list "Anyone can join founders list"   the public waitlist form
-- Both are insert-only by design; neither table is readable except by admins.
-- ---------------------------------------------------------------------------
