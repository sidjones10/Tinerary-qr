#!/usr/bin/env bash
# Story 69: first names only after answering "i'm in" or "maybe", checked
# against a throwaway Postgres with the real plan_role() from migration 132.
# Needs DATABASE_URL pointing at a test database it may fill.
#   DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres scripts/test-names-after-answering.sh
# Set SKIP_137=1 to check the rule as 132 left it (it fails).
set -euo pipefail
cd "$(dirname "$0")/.."
: "${DATABASE_URL:?set DATABASE_URL to a test database}"
run() { psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -f "$1" >/dev/null; }
# One function out of a migration file, with the grants that follow it left behind.
fn() { awk -v name="function public.$2(" 'index($0, name) && /^create or replace/ {p=1} p {print} p && /^\$[a-z]*\$;$/ {exit}' "$1"; }
run supabase/tests/names_after_answering/00_schema.sql
for f in answer_counts trip_share_ok plan_invitation plan_removed plan_role trip_whos_in; do
  fn supabase/migrations/132_on_the_plan.sql "$f"
done | psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q >/dev/null
[ -n "${SKIP_137:-}" ] || run supabase/migrations/137_names_after_answering.sql
run supabase/tests/names_after_answering/01_checks.sql
# Leave nothing the other database checks would trip over.
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -c "drop function if exists public.trip_whos_in(uuid, uuid, text), public.plan_role(uuid, uuid, text)" >/dev/null
echo "names after answering: all checks passed"
