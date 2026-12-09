-- get_mutual_connections is no longer used, and must not come back.
--
-- Migration 016 defines it, but it is not in the production database, so the
-- app's call to it returned 404 on every signed-in trip page and the app fell
-- through to reading the tables itself. The app now does only that.
--
-- 016's version is also unsafe to have around: it is security definer and
-- takes any user id, so any signed-in user could list who another user shares
-- trips with, private trips included. This makes a database built from these
-- migrations match production, where the function does not exist.

drop function if exists public.get_mutual_connections(uuid, int);
