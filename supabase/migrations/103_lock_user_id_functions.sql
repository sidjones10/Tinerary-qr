-- ============================================================================
-- 103: Server functions that trusted a user id from the caller
-- ============================================================================
--
-- Found on 2026-12-10 while closing private profile columns (083, applied the
-- same day). These SECURITY DEFINER functions were executable with the public
-- key and took a user id as an argument without checking it against the
-- caller. Profile ids are public, so a logged-out caller could:
--   export_user_data(id)        written to return anyone's full profile row and
--                               trips; it errors today (it reads a column
--                               that no longer exists), so nothing leaked
--   award_coins / spend_coins   change anyone's coin balance
--   cancel_account_deletion     cancel anyone's scheduled deletion
--   record_consent              record consent on anyone's behalf
--   toggle_like / toggle_save   like or save as anyone
--   queue_location_marketing_email  queue marketing email to anyone
--
-- 1. Functions the app never calls from the browser are closed to the browser
--    roles. The server's service role keeps them.
-- 2. Functions the app does call from the browser keep working for the
--    caller's own id and refuse any other.
--
-- Left as they are and reported: mark_deletion_warning_sent and the
-- promotion capacity functions (called by server routes with a session
-- client), get_user_conversation_ids (used inside RLS policies).
-- ============================================================================

-- 1. Not for the browser.
DO $$
DECLARE f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname IN (
        'export_user_data', 'award_coins', 'spend_coins', 'ensure_coin_balance',
        'cancel_account_deletion', 'record_consent', 'has_required_consent',
        'can_use_location_tracking', 'can_use_payments', 'can_access_private_content',
        'increment_like_count'
      )
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
  END LOOP;
END $$;

-- 2. Own id only. The check is added at the top of each existing body, so the
--    rest of the function is exactly what it was. It applies to requests from
--    the browser roles; the service role and the database itself are not held
--    to it.
DO $$
DECLARE
  f record;
  def text;
  guarded text;
BEGIN
  FOR f IN
    SELECT p.oid, p.proname,
           CASE p.proname WHEN 'queue_location_marketing_email' THEN 'p_user_id' ELSE 'user_uuid' END AS arg
    FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname IN ('toggle_like', 'toggle_save', 'user_has_liked', 'queue_location_marketing_email')
      AND p.prosrc NOT LIKE '%caller may only act as themself%'
  LOOP
    def := pg_get_functiondef(f.oid);
    guarded := regexp_replace(
      def,
      '\mBEGIN\M',
      format(
        'BEGIN
  -- caller may only act as themself
  IF coalesce(auth.role(), '''') IN (''anon'', ''authenticated'') AND auth.uid() IS DISTINCT FROM %I THEN
    RAISE EXCEPTION ''not allowed'' USING ERRCODE = ''42501'';
  END IF;',
        f.arg
      )
    );
    IF guarded = def THEN
      RAISE EXCEPTION 'could not add the caller check to %', f.proname;
    END IF;
    EXECUTE guarded;
  END LOOP;
END $$;

-- 3. The deletion monitoring counts are for admins, not for the public key.
REVOKE ALL ON account_deletion_monitoring FROM PUBLIC, anon, authenticated;
