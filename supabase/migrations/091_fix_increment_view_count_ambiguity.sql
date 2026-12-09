-- Trip views were not being counted. Every trip page posts to
-- /api/itineraries/<id>/view, which calls increment_view_count, and the call
-- failed with: column reference "itinerary_id" is ambiguous.
--
-- The parameter is named itinerary_id, the same as the column, and the body
-- used that bare name as the ON CONFLICT target, where plpgsql cannot tell
-- the two apart. The route passes the argument by that name, so the
-- signature stays as it is and the body is told to read a bare name as the
-- column. The parameter is only ever read as $1.
--
-- The function is security definer and had no fixed search_path; it gets one.

create or replace function public.increment_view_count(itinerary_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  insert into public.itinerary_metrics as m (itinerary_id, view_count)
  values ($1, 1)
  on conflict (itinerary_id) do update
    set view_count = coalesce(m.view_count, 0) + 1,
        updated_at = now();
end;
$$;

-- Logged out visitors count too.
grant execute on function public.increment_view_count(uuid) to anon, authenticated;
