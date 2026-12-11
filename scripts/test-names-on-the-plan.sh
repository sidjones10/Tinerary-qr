#!/usr/bin/env bash
# Checks who is given first names by trip_whos_in(), against a throwaway Postgres.
# Needs DATABASE_URL pointing at a test database it may fill.
#   DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres scripts/test-names-on-the-plan.sh
# Set WHOS_IN to another migration to check that one instead (the old one fails).
set -euo pipefail
cd "$(dirname "$0")/.."
: "${DATABASE_URL:?set DATABASE_URL to a test database}"
run() { psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f "$1" >/dev/null; }
run supabase/tests/names_on_the_plan/00_schema.sql
run "${WHOS_IN:-supabase/migrations/110_names_for_people_in.sql}"
run supabase/tests/names_on_the_plan/01_checks.sql
echo "names on the plan: all checks passed"
