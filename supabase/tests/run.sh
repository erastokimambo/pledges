#!/usr/bin/env bash
# Applies the migrations to a fresh database on a plain Postgres and runs the access tests.
#   DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres supabase/tests/run.sh
# The database named in DATABASE_URL is used only to create and drop "pledges_test".
set -euo pipefail
cd "$(dirname "$0")/.."
: "${DATABASE_URL:?Set DATABASE_URL to a Postgres you can create databases on}"
base="${DATABASE_URL%/*}"
psql "$DATABASE_URL" -qX -v ON_ERROR_STOP=1 -c 'drop database if exists pledges_test' -c 'create database pledges_test'
db="$base/pledges_test"
psql "$db" -qX -v ON_ERROR_STOP=1 -f tests/supabase_stub.sql
for f in migrations/*.sql; do
  echo "migrate: $f"
  psql "$db" -qX -v ON_ERROR_STOP=1 -f "$f"
done
# rls.test.sql goes first: it creates the test users and tests.* helpers the other files reuse.
for f in tests/rls.test.sql $(ls tests/*.test.sql | grep -v '^tests/rls.test.sql$'); do
  echo "test: $f"
  psql "$db" -qX -v ON_ERROR_STOP=1 -o /dev/null -f "$f"
done
echo "All database tests passed."
