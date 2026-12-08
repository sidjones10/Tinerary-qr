-- ============================================================================
-- 081: Reject itineraries whose end date is before their start date
-- ============================================================================
-- The app validates this on create and edit, but nothing stopped a reversed
-- range reaching the table (one card read "Feb 7 - Jan 29, 2026").
--
-- This is a trigger rather than a CHECK constraint on purpose: it only runs
-- when a write touches start_date or end_date, so legacy rows that are
-- already reversed are left exactly as they are and can still be updated in
-- other ways (made private, featured, etc.). They are displayed as a single
-- day until their owner fixes the dates.
-- ============================================================================

CREATE OR REPLACE FUNCTION reject_reversed_itinerary_dates()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.start_date IS NOT NULL
     AND NEW.end_date IS NOT NULL
     AND NEW.end_date < NEW.start_date
  THEN
    RAISE EXCEPTION 'End date cannot be before start date'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_reject_reversed_itinerary_dates ON itineraries;
CREATE TRIGGER trg_reject_reversed_itinerary_dates
  BEFORE INSERT OR UPDATE OF start_date, end_date ON itineraries
  FOR EACH ROW
  EXECUTE FUNCTION reject_reversed_itinerary_dates();
