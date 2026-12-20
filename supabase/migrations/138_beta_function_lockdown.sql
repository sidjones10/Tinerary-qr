-- 138: beta gate. Functions a logged-out visitor could call that the browser
-- has no reason to call. Applied to the live project on Dec 20, 2026.
--
-- The app calls none of the fully closed ones; the cron jobs run as postgres,
-- which keeps its rights. invoke_reminder_endpoint made the database post to
-- /api/reminders/send with the real cron secret for anyone who called it.
revoke execute on function public.invoke_reminder_endpoint() from public, anon, authenticated;
revoke execute on function public.cleanup_expired_verification_codes() from public, anon, authenticated;
revoke execute on function public.expire_stale_invitations() from public, anon, authenticated;
revoke execute on function public.log_error(text, text, text, text, text, uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.calculate_promotion_rank(uuid) from public, anon, authenticated;
revoke execute on function public.increment_promotion_clicks(uuid) from public, anon, authenticated;
revoke execute on function public.increment_promotion_views(uuid) from public, anon, authenticated;
-- booking-actions.ts calls these signed in, so only logged-out callers lose them.
revoke execute on function public.decrease_promotion_capacity(uuid, integer) from public, anon;
revoke execute on function public.increase_promotion_capacity(uuid, integer) from public, anon;
-- is_admin(uuid) left alone on purpose: row rules for logged-out readers call it.
