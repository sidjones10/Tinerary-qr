#!/usr/bin/env bash
# Loads the seed plans twice into a throwaway Postgres and checks the result.
#   DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres scripts/test-discover-picks.sh
set -euo pipefail
cd "$(dirname "$0")/.."
: "${DATABASE_URL:?set DATABASE_URL to a test database}"
q() { psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -qtAc "$1"; }
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f supabase/tests/discover_picks/00_schema.sql >/dev/null

# 1. No house account: the load stops and writes nothing.
if node scripts/seed-discover-picks.mjs --only thailand | psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q >/dev/null 2>&1; then
  echo "FAIL: loaded without a house account"; exit 1; fi
[ "$(q 'select count(*) from itineraries')" = 0 ] || { echo "FAIL: wrote plans without a house account"; exit 1; }

q "insert into profiles (username, name) values ('tinerarypicks', 'tinerary picks'), ('someone', 'someone')"
# Someone else already has a plan with the same title; theirs must be untouched and ours still loads.
q "insert into itineraries (user_id, title) select id, 'thailand on a backpacker budget' from profiles where username = 'someone'"

# 2. Thailand first, then everything (Thailand is skipped the second time).
node scripts/seed-discover-picks.mjs --only thailand | psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q >/dev/null
[ "$(q "select count(*) from itineraries i join profiles p on p.id=i.user_id where p.username='tinerarypicks'")" = 1 ] || { echo "FAIL: thailand"; exit 1; }
first_id=$(q "select i.id from itineraries i join profiles p on p.id=i.user_id where p.username='tinerarypicks'")
node scripts/seed-discover-picks.mjs | psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q >/dev/null
node scripts/seed-discover-picks.mjs | psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q >/dev/null

check() { local got; got=$(q "$2"); [ "$got" = "$3" ] || { echo "FAIL: $1 (got $got, want $3)"; exit 1; }; }
H="from itineraries i join profiles p on p.id=i.user_id and p.username='tinerarypicks'"
check "15 plans, once each" "select count(*) $H" 15
check "thailand kept its id" "select count(*) $H where i.id='$first_id'" 1
check "all public, listed, undated" "select count(*) $H where i.is_public and i.show_on_discover and i.date_tbd and i.start_date is null and i.end_date is null" 15
check "no covers" "select count(*) $H where i.cover_image_url is not null" 0
check "answers off" "select count(*) $H where i.invitations_enabled" 0
check "159 stops" "select count(*) from activities a join itineraries i on i.id=a.itinerary_id join profiles p on p.id=i.user_id and p.username='tinerarypicks'" 159
check "stop owner is the house account" "select count(*) from activities a join itineraries i on i.id=a.itinerary_id where a.user_id is distinct from i.user_id" 0
check "thailand ends on day 14" "select max(a.day) from activities a join itineraries i on i.id=a.itinerary_id join profiles p on p.id=i.user_id and p.username='tinerarypicks' where i.title='thailand on a backpacker budget' and a.order_index=13" "Day 14"
check "the other person's plan untouched" "select count(*) from itineraries i join profiles p on p.id=i.user_id and p.username='someone'" 1
check "Joe's kept its apostrophe" "select count(*) from activities where title = 'Joe''s Stone Crab'" 1
check "no notes switch before migration 130" "select count(*) from information_schema.columns where table_name='itineraries' and column_name='show_notes_public'" 0

# 3. After story 90's migration 130 adds show_notes_public, new picks get it on.
q "alter table itineraries add column show_notes_public boolean not null default false"
q "delete from itineraries i using profiles p where p.id = i.user_id and p.username = 'tinerarypicks' and i.title = 'la food tour'"
node scripts/seed-discover-picks.mjs | psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q >/dev/null
check "notes public on the reloaded plan" "select count(*) $H where i.show_notes_public" 1
check "still 15 plans" "select count(*) $H" 15
echo "discover picks: all checks passed"
