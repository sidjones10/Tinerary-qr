-- Shares were never counted, and the save counter had a second, broken path.
--
-- increment_share_count and increment_save_count were written like
-- increment_view_count (fixed in 091): a parameter named itinerary_id, the
-- same as the column, used bare as the ON CONFLICT target. Both failed with:
-- column reference "itinerary_id" is ambiguous.
--
-- Shares: nothing else counts them, so share_count stayed at zero for every
-- trip. The function gets the same repair as 091. The app passes the argument
-- by name, so the signature stays as it is.

create or replace function public.increment_share_count(itinerary_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  insert into public.itinerary_metrics as m (itinerary_id, share_count)
  values ($1, 1)
  on conflict (itinerary_id) do update
    set share_count = coalesce(m.share_count, 0) + 1,
        updated_at = now();
end;
$$;

grant execute on function public.increment_share_count(uuid) to anon, authenticated;

-- Saves: save_count is already kept right by the save_count_increment and
-- save_count_decrement triggers on saved_itineraries. Every place the app
-- called increment_save_count had just inserted that row, so a working
-- function would have counted each save twice. The app no longer calls it,
-- and it goes, so it cannot be repaired into a double count later.

drop function if exists public.increment_save_count(uuid);
