-- Story 66: discover cards lead with the owner's photos.
--
-- 1. itinerary_cover_media: up to 3 photos (or, later, 1 video) the owner
--    picked on purpose for discover. Separate from the group photo album
--    (event_photos), which stays group-only. Rows go when the trip goes
--    (on delete cascade); DELETE /api/trips/[id] removes the files.
-- 2. A public storage bucket, cover-media, with files at
--    <itinerary id>/<file>. Only the trip's owner can add or remove files.
-- 3. set_cover_media(): the owner saves the whole list in one go (order,
--    adds, removals) and gets back the files that are no longer used.
-- 4. Reports: while a plan has a pending report in itinerary_reports, its
--    cover media is under review and left out of discover. An admin
--    dismissing or resolving the report puts it back; an admin can also
--    remove it (server route, audit logged).
--
-- Nothing existing is changed or deleted.

-- 1. The table.
create table if not exists public.itinerary_cover_media (
  id uuid primary key default gen_random_uuid(),
  itinerary_id uuid not null references public.itineraries(id) on delete cascade,
  kind text not null default 'photo' check (kind in ('photo', 'video')),
  storage_path text not null,
  url text not null,
  poster_url text,
  position smallint not null check (position between 0 and 2),
  width integer,
  height integer,
  under_review boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  unique (itinerary_id, position)
);
create index if not exists itinerary_cover_media_itinerary on public.itinerary_cover_media (itinerary_id, position);

alter table public.itinerary_cover_media enable row level security;

-- Anyone may read the cover media of a plan that is on discover, unless it is
-- under review. The owner always reads their own.
drop policy if exists "cover media on discover" on public.itinerary_cover_media;
create policy "cover media on discover" on public.itinerary_cover_media
  for select to anon, authenticated
  using (
    (
      not under_review
      and exists (
        select 1 from public.itineraries i
        where i.id = itinerary_cover_media.itinerary_id
          and i.is_public
          and coalesce(i.show_on_discover, true)
          and not coalesce(i.hidden_from_discover, false)
      )
    )
    or exists (
      select 1 from public.itineraries i
      where i.id = itinerary_cover_media.itinerary_id and i.user_id = auth.uid()
    )
  );
-- No insert/update/delete policy: writes go through set_cover_media() and
-- the server's admin route.

grant select on public.itinerary_cover_media to anon, authenticated;

-- 2. Storage.
do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('cover-media', 'cover-media', true, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do nothing;
  end if;
end $$;

do $$
begin
  if to_regclass('storage.objects') is null then return; end if;
  execute 'drop policy if exists "cover media: owner adds" on storage.objects';
  execute 'drop policy if exists "cover media: owner removes" on storage.objects';
  execute $p$
    create policy "cover media: owner adds" on storage.objects
      for insert to authenticated
      with check (
        bucket_id = 'cover-media'
        and exists (
          select 1 from public.itineraries i
          where i.id::text = (storage.foldername(name))[1] and i.user_id = auth.uid()
        )
      )
  $p$;
  execute $p$
    create policy "cover media: owner removes" on storage.objects
      for delete to authenticated
      using (
        bucket_id = 'cover-media'
        and exists (
          select 1 from public.itineraries i
          where i.id::text = (storage.foldername(name))[1] and i.user_id = auth.uid()
        )
      )
  $p$;
end $$;

-- 4 (used by 3). Is this plan's media waiting for an admin?
create or replace function public.cover_media_reported(p_itinerary_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select exists (
    select 1 from itinerary_reports r where r.itinerary_id = p_itinerary_id and r.status = 'pending'
  );
$$;
revoke all on function public.cover_media_reported(uuid) from public, anon, authenticated;

-- 3. Save the owner's list.
--
-- p_items: [{storage_path, url, kind?, width?, height?}], in order, first is
-- the cover. Up to 3 photos, or exactly 1 video. An empty list is "none".
-- Every path must be in this trip's folder and every url must be that path's
-- public address, so a row can only point at a file the owner uploaded here.
-- Returns the storage paths no longer used, for the caller to delete.
create or replace function public.set_cover_media(p_itinerary_id uuid, p_items jsonb)
returns text[]
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_owner uuid;
  v_item jsonb;
  v_pos integer := 0;
  v_path text;
  v_url text;
  v_kind text;
  v_videos integer;
  v_count integer;
  v_old text[];
  v_new text[] := '{}';
  v_review boolean;
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  select user_id into v_owner from itineraries where id = p_itinerary_id;
  if v_owner is null or v_owner <> auth.uid() then
    raise exception 'only the person who made this can change its cover' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'cover media must be a list' using errcode = '22023';
  end if;

  v_count := jsonb_array_length(p_items);
  select count(*) into v_videos from jsonb_array_elements(p_items) e where coalesce(e->>'kind', 'photo') = 'video';
  if v_count > 3 then
    raise exception 'up to 3 photos' using errcode = '22023';
  end if;
  if v_videos > 0 and v_count <> 1 then
    raise exception 'one video, on its own' using errcode = '22023';
  end if;

  select coalesce(array_agg(storage_path), '{}') into v_old from itinerary_cover_media where itinerary_id = p_itinerary_id;
  v_review := cover_media_reported(p_itinerary_id);

  delete from itinerary_cover_media where itinerary_id = p_itinerary_id;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_path := v_item->>'storage_path';
    v_url := v_item->>'url';
    v_kind := coalesce(v_item->>'kind', 'photo');
    if v_kind not in ('photo', 'video') then
      raise exception 'unknown kind %', v_kind using errcode = '22023';
    end if;
    if v_path is null or v_path not like p_itinerary_id::text || '/%' or v_path like '%..%' then
      raise exception 'that file is not in this trip''s folder' using errcode = '22023';
    end if;
    if v_url is null or right(v_url, length('/storage/v1/object/public/cover-media/' || v_path)) <> '/storage/v1/object/public/cover-media/' || v_path then
      raise exception 'that address is not this file' using errcode = '22023';
    end if;
    insert into itinerary_cover_media (itinerary_id, kind, storage_path, url, position, width, height, under_review, created_by)
    values (
      p_itinerary_id, v_kind, v_path, v_url, v_pos,
      nullif(v_item->>'width', '')::integer, nullif(v_item->>'height', '')::integer,
      v_review, auth.uid()
    );
    v_new := v_new || v_path;
    v_pos := v_pos + 1;
  end loop;

  return array(select unnest(v_old) except select unnest(v_new));
end;
$$;
revoke all on function public.set_cover_media(uuid, jsonb) from public, anon;
grant execute on function public.set_cover_media(uuid, jsonb) to authenticated;

-- 4. Reports hide the media until an admin has looked.
create or replace function public.cover_media_follow_reports()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_id uuid := coalesce(new.itinerary_id, old.itinerary_id);
begin
  update itinerary_cover_media
  set under_review = cover_media_reported(v_id)
  where itinerary_id = v_id;
  return null;
end;
$$;
revoke all on function public.cover_media_follow_reports() from public, anon, authenticated;

drop trigger if exists cover_media_follow_reports on public.itinerary_reports;
create trigger cover_media_follow_reports
  after insert or update of status or delete on public.itinerary_reports
  for each row execute function public.cover_media_follow_reports();
