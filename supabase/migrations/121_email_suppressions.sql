-- Story 50: stop emailing addresses that bounce or complain.
--
-- email_suppressions is the one list every send checks (lib/email-suppression.ts).
-- An address is added by the Resend webhook after a hard bounce, a spam
-- complaint, or its 3rd bounce of any kind. Adding an address switches that
-- person's marketing consent off.
--
-- Only the service role reads or writes the list. Admins see it masked through
-- admin_email_suppressions, the same way as admin_email_logs (migration 118).
--
-- The backfill below applies the same rules to the bounces and complaints
-- already in email_logs. Nothing is deleted.

CREATE TABLE IF NOT EXISTS public.email_suppressions (
  email        text PRIMARY KEY CHECK (email = lower(btrim(email)) AND email <> ''),
  reason       text NOT NULL CHECK (reason IN ('hard_bounce', 'complaint', 'repeated_bounce')),
  email_log_id uuid REFERENCES public.email_logs(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.email_suppressions ENABLE ROW LEVEL SECURITY;
-- No policies: only the service role (which bypasses RLS) can touch it.
REVOKE ALL ON public.email_suppressions FROM PUBLIC, anon, authenticated;

-- Marketing off for whoever owns a suppressed address.
CREATE OR REPLACE FUNCTION public.email_suppression_marketing_off()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.profiles
     SET marketing_consent = false
   WHERE lower(btrim(email)) = NEW.email
     AND marketing_consent IS DISTINCT FROM false;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.email_suppression_marketing_off() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS email_suppression_marketing_off ON public.email_suppressions;
CREATE TRIGGER email_suppression_marketing_off
  AFTER INSERT ON public.email_suppressions
  FOR EACH ROW EXECUTE FUNCTION public.email_suppression_marketing_off();

-- What admins see: masked address, reason, when.
CREATE OR REPLACE VIEW public.admin_email_suppressions WITH (security_barrier = true) AS
  SELECT public.mask_email(email) AS email,
         reason,
         created_at
    FROM public.email_suppressions
   WHERE public.is_admin(auth.uid());

REVOKE ALL ON public.admin_email_suppressions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.admin_email_suppressions TO authenticated;

-- Backfill from what's already logged. Same rules as classifyBounce() in
-- lib/email-suppression.ts: Resend says Permanent, Resend's own suppression
-- sub-types, or a diagnostic that means the domain or mailbox doesn't exist.
WITH logged AS (
  SELECT id,
         lower(btrim(recipient_email)) AS email,
         created_at,
         CASE
           WHEN complained_at IS NOT NULL OR status = 'complained' THEN 'complaint'
           WHEN (bounced_at IS NOT NULL OR status = 'bounced')
                AND (
                  error_message ~* '"type"\s*:\s*"permanent"'
                  OR error_message ~* '"subType"\s*:\s*"(suppressed|onaccountsuppressionlist|noemail)"'
                  OR error_message ~* 'lookup dns|domain not found|no such domain|nxdomain|host not found|user unknown|no such user|does not exist|unknown recipient|recipient address rejected'
                ) THEN 'hard_bounce'
         END AS reason
    FROM public.email_logs
   WHERE coalesce(btrim(recipient_email), '') <> ''
),
repeated AS (
  SELECT lower(btrim(recipient_email)) AS email,
         (array_agg(id ORDER BY created_at DESC))[1] AS id,
         max(created_at) AS created_at
    FROM public.email_logs
   WHERE (bounced_at IS NOT NULL OR status = 'bounced')
     AND coalesce(btrim(recipient_email), '') <> ''
   GROUP BY 1
  HAVING count(*) >= 3
),
candidates AS (
  SELECT email, reason, id, created_at, 1 AS rank FROM logged WHERE reason = 'complaint'
  UNION ALL
  SELECT email, reason, id, created_at, 2 FROM logged WHERE reason = 'hard_bounce'
  UNION ALL
  SELECT email, 'repeated_bounce', id, created_at, 3 FROM repeated
)
INSERT INTO public.email_suppressions (email, reason, email_log_id, created_at)
SELECT DISTINCT ON (email) email, reason, id, created_at
  FROM candidates
 ORDER BY email, rank, created_at
ON CONFLICT (email) DO NOTHING;
