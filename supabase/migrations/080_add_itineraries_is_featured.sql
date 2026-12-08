-- ============================================================================
-- 080: Curated guest feed — itineraries.is_featured
-- ============================================================================
-- Logged-out visitors (/browse -> /discover?guest=true, and the homepage) only
-- see itineraries an admin has marked as featured. Nothing is deleted: every
-- existing row keeps is_featured = false and simply stops appearing to guests.
--
-- Signed-in feeds and direct links to public itineraries are unaffected.
-- ============================================================================

ALTER TABLE itineraries
  ADD COLUMN IF NOT EXISTS is_featured BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN itineraries.is_featured IS
  'Curated for the logged-out guest feed and homepage. Only admins (or the service role / SQL editor) can change it; see guard_itinerary_is_featured().';

-- The guest feed reads featured rows only; keep that lookup off the full table.
CREATE INDEX IF NOT EXISTS idx_itineraries_featured
  ON itineraries (created_at DESC)
  WHERE is_featured;

-- The existing UPDATE policies let an owner change any column on their own
-- itinerary, which would let anyone feature themselves. Guard the column:
--   * making an itinerary private always un-features it;
--   * only admins, the service role, or a direct database session (SQL editor,
--     migrations: no JWT role) may change the flag;
--   * anyone else's attempt is ignored rather than raised, so ordinary saves
--     that happen to echo the column back keep working.
CREATE OR REPLACE FUNCTION guard_itinerary_is_featured()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  previous BOOLEAN := CASE WHEN TG_OP = 'UPDATE' THEN OLD.is_featured ELSE false END;
BEGIN
  IF NEW.is_public IS NOT TRUE THEN
    NEW.is_featured := false;
    RETURN NEW;
  END IF;

  IF NEW.is_featured IS NOT DISTINCT FROM previous THEN
    RETURN NEW;
  END IF;

  IF auth.role() IS NULL
     OR auth.role() = 'service_role'
     OR EXISTS (
       SELECT 1 FROM profiles p
       WHERE p.id = auth.uid() AND (p.is_admin = true OR p.role = 'admin')
     )
  THEN
    RETURN NEW;
  END IF;

  NEW.is_featured := previous;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_itinerary_is_featured ON itineraries;
CREATE TRIGGER trg_guard_itinerary_is_featured
  BEFORE INSERT OR UPDATE ON itineraries
  FOR EACH ROW
  EXECUTE FUNCTION guard_itinerary_is_featured();
