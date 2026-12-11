-- ============================================================================
-- 116: one honest account deletion (story 36)
-- ============================================================================
--
-- What production did on 11 Dec 2026:
--   * The settings dialog wrote account_deleted_at and deletion_scheduled_for
--     straight from the browser (any date the browser chose).
--   * pg_cron "delete-expired-accounts-daily" runs delete_expired_accounts()
--     at 02:00 UTC and deletes every account whose date has passed.
--   * The Vercel cron /api/cron/send-deletion-warnings sends the 7-day email.
--   * The dialog and the email said "log in and we'll cancel". Nothing did:
--     the login trigger from migration 005 is not in production, and the app
--     never called cancel_account_deletion(). Signing in changed nothing.
--   * get_accounts_needing_deletion_warning(), get_accounts_scheduled_for_
--     deletion(), mark_deletion_warning_sent() and delete_expired_accounts()
--     were executable with the public key, so anyone could list the email
--     address of every account waiting to be deleted.
--
-- After this migration:
--   * request_account_deletion() schedules the caller's own deletion 30 days
--     out. Asking again keeps the date already set.
--   * keep_my_account() cancels the caller's own pending deletion and clears
--     the warning flag. This is the only way to cancel from the app.
--   * The browser roles can no longer write the three deletion columns.
--   * The list, mark and delete functions are for the server key only. pg_cron
--     runs as the database owner and is not affected.
-- Nothing is deleted or changed by applying this.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.request_account_deletion()
RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  me uuid := auth.uid();
  scheduled timestamptz;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
  END IF;

  UPDATE profiles
  SET account_deleted_at = now(),
      deletion_scheduled_for = now() + interval '30 days',
      deletion_warning_sent_at = NULL
  WHERE id = me AND account_deleted_at IS NULL
  RETURNING deletion_scheduled_for INTO scheduled;

  IF scheduled IS NULL THEN
    SELECT deletion_scheduled_for INTO scheduled FROM profiles WHERE id = me;
  END IF;
  RETURN scheduled;
END;
$$;

CREATE OR REPLACE FUNCTION public.keep_my_account()
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  me uuid := auth.uid();
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'not signed in' USING ERRCODE = '42501';
  END IF;
  UPDATE profiles
  SET account_deleted_at = NULL,
      deletion_scheduled_for = NULL,
      deletion_warning_sent_at = NULL
  WHERE id = me AND account_deleted_at IS NOT NULL;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.request_account_deletion() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.keep_my_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_account_deletion() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.keep_my_account() TO authenticated, service_role;

-- The browser roles may not set or clear the deletion columns directly (this
-- also covers the "admins can update any profile" policy). The two functions
-- above run as the owner and are not held to it.
CREATE OR REPLACE FUNCTION public.guard_deletion_columns()
RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated')
     AND (NEW.account_deleted_at IS DISTINCT FROM OLD.account_deleted_at
       OR NEW.deletion_scheduled_for IS DISTINCT FROM OLD.deletion_scheduled_for
       OR NEW.deletion_warning_sent_at IS DISTINCT FROM OLD.deletion_warning_sent_at) THEN
    RAISE EXCEPTION 'use request_account_deletion() or keep_my_account()' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_deletion_columns ON public.profiles;
CREATE TRIGGER guard_deletion_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_deletion_columns();

-- Server key only.
DO $$
DECLARE f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname IN (
        'get_accounts_needing_deletion_warning', 'get_accounts_scheduled_for_deletion',
        'mark_deletion_warning_sent', 'delete_expired_accounts', 'cancel_account_deletion',
        'send_deletion_warning_emails', 'trigger_deletion_warnings_manual'
      )
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
  END LOOP;
END $$;

-- Signing in no longer cancels anything (it never did in production; this
-- removes the migration-005 trigger wherever it was created).
DO $$
BEGIN
  IF to_regclass('auth.sessions') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS trigger_auto_cancel_deletion ON auth.sessions';
  END IF;
END $$;
DROP FUNCTION IF EXISTS public.auto_cancel_deletion_on_login();
