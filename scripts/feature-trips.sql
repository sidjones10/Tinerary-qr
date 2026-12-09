-- ============================================================================
-- Feature trips in the logged-out guest feed and on the homepage
-- ============================================================================
-- Run in the Supabase SQL editor (requires migration 080). Admins can also do
-- this one trip at a time from /admin/itineraries -> "Feature in guest feed".
--
-- Only public itineraries can be featured; the database silently keeps a
-- private one un-featured.
-- ============================================================================

-- 1. See what is public and could be featured, and what is featured now.
SELECT i.id,
       i.title,
       i.location,
       i.start_date,
       i.end_date,
       i.is_featured,
       i.image_url IS NOT NULL AS has_cover,
       (SELECT count(*) FROM activities a WHERE a.itinerary_id = i.id) AS activities,
       p.username
FROM itineraries i
LEFT JOIN profiles p ON p.id = i.user_id
WHERE i.is_public = true
ORDER BY i.is_featured DESC, i.created_at DESC;

-- 2. Feature the ones you want. Replace the ids below with ids from step 1.
-- UPDATE itineraries
-- SET is_featured = true
-- WHERE id IN (
--   '00000000-0000-0000-0000-000000000001',
--   '00000000-0000-0000-0000-000000000002',
--   '00000000-0000-0000-0000-000000000003',
--   '00000000-0000-0000-0000-000000000004',
--   '00000000-0000-0000-0000-000000000005'
-- );

-- 3. To take one back out of the guest feed (the trip itself is untouched):
-- UPDATE itineraries SET is_featured = false WHERE id = '00000000-0000-0000-0000-000000000001';
