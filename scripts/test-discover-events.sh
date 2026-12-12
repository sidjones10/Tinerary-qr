#!/usr/bin/env bash
# Checks story 67's discover measuring and "see the original" against a throwaway Postgres.
#   DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres scripts/test-discover-events.sh
set -euo pipefail
cd "$(dirname "$0")/.."
: "${DATABASE_URL:?set DATABASE_URL to a test database}"
run() { psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f "$1" >/dev/null; }
run supabase/tests/discover_events/00_schema.sql
run supabase/migrations/128_discover_events.sql
run supabase/tests/discover_events/01_checks.sql
echo "discover events: all checks passed"
