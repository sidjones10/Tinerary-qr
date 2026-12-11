-- ============================================================================
-- 118: admins see only what the job needs (story 81)
--
-- Admin pages read people's details through admin_profiles, and the email log
-- straight from email_logs. Both handed every admin every full address.
--
-- After this migration:
--   * admin_profiles returns email and parental_email masked ("d•••@utsa.edu").
--   * Admins can no longer read email_logs directly. They read
--     admin_email_logs: delivery status with the address masked and no raw
--     provider ids or payloads. Those stay behind the server's
--     "technical details" route.
--   * admin_user_ids_for_email() lets an admin find a person by typing their
--     full address (exact match only, so it can't be used to list addresses).
--
-- The full address comes only from POST /api/admin/reveal-email, which runs
-- with the service role and writes "email_revealed" to admin_audit_logs before
-- it answers. Server code that sends email reads profiles with the service
-- role, which none of this affects.
--
-- Nothing is deleted: this only changes what admins' own sessions can read.
-- Safe to run twice.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.mask_email(p text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN p IS NULL OR p = '' THEN p
    WHEN strpos(p, '@') < 2 THEN '•••'
    ELSE left(p, 1) || '•••' || substr(p, length(p) - strpos(reverse(p), '@') + 1)
  END
$$;

-- admin_profiles: every profile column, as now, but with the addresses masked.
-- Built from the live column list so no column is lost or reordered.
DO $$
DECLARE
  cols text;
BEGIN
  SELECT string_agg(
           CASE WHEN column_name IN ('email', 'parental_email')
                THEN format('public.mask_email(%I) AS %I', column_name, column_name)
                ELSE format('%I', column_name) END,
           ', ' ORDER BY ordinal_position)
    INTO cols
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'profiles';

  EXECUTE 'DROP VIEW IF EXISTS public.admin_profiles';
  EXECUTE format(
    'CREATE VIEW public.admin_profiles WITH (security_barrier = true) AS '
    'SELECT %s FROM public.profiles WHERE public.is_admin(auth.uid())', cols);
END $$;

REVOKE ALL ON public.admin_profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.admin_profiles TO authenticated;

-- email_logs: admins lose direct read access (the service role keeps it).
DROP POLICY IF EXISTS "Admins can view all email logs" ON public.email_logs;

CREATE OR REPLACE VIEW public.admin_email_logs WITH (security_barrier = true) AS
  SELECT id,
         user_id,
         public.mask_email(recipient_email) AS recipient_email,
         email_type,
         subject,
         status,
         delivered_at,
         opened_at,
         clicked_at,
         bounced_at,
         complained_at,
         created_at
    FROM public.email_logs
   WHERE public.is_admin(auth.uid());

REVOKE ALL ON public.admin_email_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.admin_email_logs TO authenticated;

-- Find a person by their full address. Exact match only.
CREATE OR REPLACE FUNCTION public.admin_user_ids_for_email(p_email text)
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id
    FROM public.profiles
   WHERE public.is_admin(auth.uid())
     AND strpos(coalesce(p_email, ''), '@') > 1
     AND lower(email) = lower(trim(p_email))
$$;

REVOKE ALL ON FUNCTION public.admin_user_ids_for_email(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_user_ids_for_email(text) TO authenticated;
