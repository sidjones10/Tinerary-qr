-- Beta waitlist: strangers leave an email (and, if they want, an instagram
-- handle and a city) to be invited to the beta in a later wave.
--
-- Separate from founders_list (migration 073), which is the "email me when
-- there's news" list. Being on this one means "invite me to the beta", and
-- nothing else. Nobody on it gets marketing email from it.
--
-- Insert only. anon and authenticated may add a row and do nothing else:
-- no select, update or delete policy exists, so nobody can read the list
-- through the API, not even admins. Sid reads it in the Supabase dashboard
-- (service role). The API route inserts without returning the row, so it
-- never needs select.
--
-- Nothing else is touched. Rollback:
--   DROP TABLE IF EXISTS public.beta_waitlist;

CREATE TABLE IF NOT EXISTS public.beta_waitlist (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email            text NOT NULL UNIQUE
                     CHECK (email = lower(btrim(email)) AND email <> '' AND char_length(email) <= 254),
  instagram_handle text CHECK (instagram_handle IS NULL OR instagram_handle ~ '^[a-z0-9._]{1,30}$'),
  city             text CHECK (city IS NULL OR (city <> '' AND char_length(city) <= 80)),
  source           text CHECK (source IS NULL OR char_length(source) <= 100),
  created_at       timestamptz NOT NULL DEFAULT now(),
  invited_at       timestamptz
);

CREATE INDEX IF NOT EXISTS beta_waitlist_created_at_idx ON public.beta_waitlist (created_at);

ALTER TABLE public.beta_waitlist ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.beta_waitlist FROM PUBLIC, anon, authenticated;
-- Only the columns a visitor fills in. id, created_at and invited_at are set
-- by the database or by Sid.
GRANT INSERT (email, instagram_handle, city, source) ON public.beta_waitlist TO anon, authenticated;

DROP POLICY IF EXISTS "Anyone can join the beta waitlist" ON public.beta_waitlist;
CREATE POLICY "Anyone can join the beta waitlist" ON public.beta_waitlist
  FOR INSERT TO anon, authenticated
  WITH CHECK (invited_at IS NULL);
