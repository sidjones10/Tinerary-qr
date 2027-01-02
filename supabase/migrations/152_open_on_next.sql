-- Story 119, follow-up: everyone opens on full-screen discover unless they
-- pick something else. Null was "whatever's next"; it now means "hasn't
-- picked", so "whatever's next" needs a value of its own to be kept.
--
-- No row is changed. Code from before this reads 'next' as the old rule.

alter table public.user_preferences drop constraint if exists user_preferences_open_on_check;
alter table public.user_preferences add constraint user_preferences_open_on_check
  check (open_on is null or open_on in ('next', 'discover', 'plans'));
