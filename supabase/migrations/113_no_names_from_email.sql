-- Story 70: a name is never built from an email address.
--
-- Until now handle_new_user() filled profiles.name with the part of the email
-- before the "@" ("laurenmartinez0929"), and profiles.username with that plus
-- "_" and eight characters of the account id ("qa-test-dani_cffaf7ad"). Both
-- were shown to friends as "made by ...", and both give away part of the
-- person's email address to anyone with a link.
--
-- 1. New accounts: the name is only ever what the person typed. A name or
--    username that is just the email handle is not used; it is left empty,
--    the interface says "someone", and the person is asked for a name.
-- 2. Existing accounts whose name or username was made from their email:
--    the values are copied, unchanged, into profile_names_from_email (which
--    only the service role can read), and then cleared on the profile so
--    nobody sees them. Nothing is deleted. The person is asked for a name
--    the next time they are signed in; when they give one, named_at is set.
--    To undo for one account:
--      UPDATE profiles p SET name = f.old_name, username = f.old_username
--      FROM profile_names_from_email f WHERE f.user_id = p.id AND p.id = '<id>';

-- True when `value` is the email address, its handle, or the handle with
-- "_" and eight hex characters on the end.
CREATE OR REPLACE FUNCTION public.is_from_email(p_value text, p_email text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $$
  SELECT CASE
    WHEN nullif(btrim(coalesce(p_value, '')), '') IS NULL THEN false
    WHEN position('@' IN p_value) > 0 THEN true
    WHEN nullif(lower(btrim(split_part(coalesce(p_email, ''), '@', 1))), '') IS NULL
      OR position('@' IN coalesce(p_email, '')) = 0 THEN false
    ELSE
      lower(btrim(p_value)) = lower(btrim(split_part(p_email, '@', 1)))
      OR (
        left(lower(btrim(p_value)), length(lower(btrim(split_part(p_email, '@', 1))))) = lower(btrim(split_part(p_email, '@', 1)))
        AND substr(lower(btrim(p_value)), length(lower(btrim(split_part(p_email, '@', 1)))) + 1) ~ '^_[0-9a-f]{8}$'
      )
  END
$$;

-- Where the old values are kept. No policies: only the service role reads it.
CREATE TABLE IF NOT EXISTS public.profile_names_from_email (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  old_name text,
  old_username text,
  flagged_at timestamptz NOT NULL DEFAULT now(),
  -- When the person typed a name of their own.
  named_at timestamptz
);
ALTER TABLE public.profile_names_from_email ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.profile_names_from_email FROM anon, authenticated;

-- New accounts: a typed name or username, never one made from the email.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_name text := nullif(btrim(NEW.raw_user_meta_data->>'name'), '');
  v_username text := nullif(btrim(NEW.raw_user_meta_data->>'username'), '');
BEGIN
  IF public.is_from_email(v_name, NEW.email) THEN
    v_name := NULL;
  END IF;
  IF public.is_from_email(v_username, NEW.email)
     OR EXISTS (SELECT 1 FROM public.profiles WHERE username = v_username) THEN
    v_username := NULL;
  END IF;

  INSERT INTO public.profiles (id, email, name, username, created_at, updated_at)
  VALUES (NEW.id, NEW.email, v_name, v_username, NOW(), NOW())
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

-- When someone flagged here types a name, note when.
CREATE OR REPLACE FUNCTION public.note_name_given()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF nullif(btrim(coalesce(NEW.name, '')), '') IS NOT NULL
     AND NEW.name IS DISTINCT FROM OLD.name THEN
    UPDATE public.profile_names_from_email
    SET named_at = now()
    WHERE user_id = NEW.id AND named_at IS NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_note_name_given ON public.profiles;
CREATE TRIGGER trg_note_name_given
AFTER UPDATE OF name ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.note_name_given();

-- Existing accounts: keep the old values, then stop showing them.
INSERT INTO public.profile_names_from_email (user_id, old_name, old_username)
SELECT p.id, p.name, p.username
FROM public.profiles p
WHERE public.is_from_email(p.name, p.email) OR public.is_from_email(p.username, p.email)
ON CONFLICT (user_id) DO NOTHING;

UPDATE public.profiles p
SET
  name = CASE WHEN public.is_from_email(p.name, p.email) THEN NULL ELSE p.name END,
  username = CASE WHEN public.is_from_email(p.username, p.email) THEN NULL ELSE p.username END
FROM public.profile_names_from_email f
WHERE f.user_id = p.id
  AND f.named_at IS NULL
  AND (public.is_from_email(p.name, p.email) OR public.is_from_email(p.username, p.email));
