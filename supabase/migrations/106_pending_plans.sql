-- ============================================================================
-- A plan waiting for its maker to come back from an email link.
-- ============================================================================
-- Someone signed out builds a plan and taps "send the link" with an email
-- that already has an account. They are not signed in on the spot (the email
-- has not been shown to be theirs), so the plan is kept here and the emailed
-- link carries its token. Opened on any device, the link signs them in and
-- the plan is there.
--
-- Only the site's server reads or writes this table.

CREATE TABLE IF NOT EXISTS public.pending_plans (
  token text PRIMARY KEY DEFAULT replace(gen_random_uuid()::text, '-', ''),
  email text NOT NULL,
  draft jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz
);

CREATE INDEX IF NOT EXISTS pending_plans_email_idx ON public.pending_plans (lower(email));

ALTER TABLE public.pending_plans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pending_plans FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.pending_plans TO service_role;
