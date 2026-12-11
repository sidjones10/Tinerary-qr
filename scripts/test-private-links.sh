#!/usr/bin/env bash
# Runs the link migrations against a throwaway Postgres and checks them.
# Needs DATABASE_URL pointing at an empty database it may fill.
#   DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres scripts/test-private-links.sh
set -euo pipefail
cd "$(dirname "$0")/.."
: "${DATABASE_URL:?set DATABASE_URL to an empty test database}"
run() { psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f "$1" >/dev/null; }
run supabase/tests/private_links/00_schema.sql
run supabase/migrations/094_trip_slugs.sql
run supabase/tests/private_links/01_before.sql
for m in supabase/migrations/105_private_links.sql; do [ -f "$m" ] && run "$m"; done
run supabase/tests/private_links/02_checks.sql
echo "private links: all checks passed"
