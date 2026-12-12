#!/usr/bin/env bash
# Checks story 66's cover media rules against a throwaway Postgres.
#   DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres scripts/test-cover-media.sh
# Set SKIP_125=1 to run the checks without migration 125 (they fail).
set -euo pipefail
cd "$(dirname "$0")/.."
: "${DATABASE_URL:?set DATABASE_URL to a test database}"
run() { psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f "$1" >/dev/null; }
run supabase/tests/cover_media/00_schema.sql
[ -n "${SKIP_125:-}" ] || run supabase/migrations/125_cover_media.sql
run supabase/tests/cover_media/01_checks.sql
echo "cover media: all checks passed"
