#!/usr/bin/env bash
# Restore drill for docs/RESTORE.md (scenario a): dump a source database with the same pg_dump
# flags as .github/workflows/backup.yml, restore it into a THROWAWAY fresh local Supabase stack
# (own project id and ports, so the everyday `daylog` stack is never touched), restore the photos,
# and compare row counts table by table. The throwaway stack is stopped and deleted at the end.
#
#   scripts/verify-restore.sh                 # source = the local stack (127.0.0.1:54322)
#   SRC_DB_URL=... SRC_API_URL=... SRC_SERVICE_KEY=... scripts/verify-restore.sh
#   KEEP=1 scripts/verify-restore.sh          # leave the throwaway stack running to poke at it
#
# Needs docker and the repo's Supabase CLI (pnpm install). Never point TARGET at production.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC_DB_URL="${SRC_DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
PG_IMAGE="${PG_IMAGE:-postgres:17-alpine}"
TEST_ID="daylog-restore-test"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/daylog-restore.XXXXXX")"
DUMP="$WORK/dump"
mkdir -p "$DUMP"
supa() { (cd "$ROOT" && pnpm exec supabase "$@"); }
# Value of KEY from `supabase status -o env` output on stdin (never printed).
envval() { sed -n "s/^$1=\"\{0,1\}\([^\"]*\)\"\{0,1\}\$/\1/p"; }

# Postgres client tools run in a container that matches the server major version, so a host
# pg_dump of another version never matters. Host ports are reached via host.docker.internal.
in_docker() { sed -e 's/127\.0\.0\.1/host.docker.internal/' -e 's/localhost/host.docker.internal/' <<<"$1"; }
pg() { docker run --rm -i --add-host=host.docker.internal:host-gateway -v "$DUMP:/dump" "$PG_IMAGE" "$@"; }

# shellcheck disable=SC2329 # invoked by the EXIT trap
cleanup() {
  if [[ "${KEEP:-0}" != "1" ]]; then
    echo "== stopping throwaway stack $TEST_ID"
    supa stop --no-backup --workdir "$WORK/stack" >/dev/null 2>&1 || true
    rm -rf "$WORK"
  else
    echo "== KEEP=1: throwaway stack left running (workdir $WORK/stack)"
  fi
}
trap cleanup EXIT

SRC="$(in_docker "$SRC_DB_URL")"

echo "== 1. dump the source (same flags as backup.yml)"
pg pg_dump "$SRC" -Fc -Z 9 --no-owner -n public -n private -n supabase_migrations -f /dump/daylog.dump
pg pg_dump "$SRC" -Fc -Z 9 --no-owner --data-only -t auth.users -t auth.identities -f /dump/auth.dump
pg pg_dump "$SRC" --schema-only --no-owner -n public -n private -f /dump/schema.sql
pg psql "$SRC" -At -v ON_ERROR_STOP=1 -f - <"$ROOT/scripts/backup/row-counts.sql" >"$DUMP/row-counts.txt"
ls -l "$DUMP"

echo "== 2. start a fresh throwaway Supabase stack ($TEST_ID, ports 554xx) with the repo migrations"
mkdir -p "$WORK/stack/supabase"
cp -R "$ROOT/supabase/migrations" "$WORK/stack/supabase/migrations"
cp "$ROOT/supabase/seed.sql" "$WORK/stack/supabase/seed.sql"
sed -E -e "s/\"project_id\": \"daylog\"/\"project_id\": \"$TEST_ID\"/" \
  -e 's/(port"?: )543([0-9]{2})/\1554\2/' -e 's/"inspector_port": 8083/"inspector_port": 8183/' \
  "$ROOT/supabase/config.jsonc" >"$WORK/stack/supabase/config.jsonc"
grep -q "\"project_id\": \"$TEST_ID\"" "$WORK/stack/supabase/config.jsonc"
supa start --workdir "$WORK/stack" \
  -x realtime,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor >/dev/null
TARGET_DB_URL="postgresql://postgres:postgres@127.0.0.1:55422/postgres"
TGT="$(in_docker "$TARGET_DB_URL")"
STATUS="$(supa status --workdir "$WORK/stack" -o env 2>/dev/null)"
TGT_API_URL="$(envval API_URL <<<"$STATUS")"
TGT_SERVICE_KEY="$(envval SECRET_KEY <<<"$STATUS")"
[[ "$TGT_API_URL" == *":55421"* ]] || { echo "throwaway API is not on port 55421: $TGT_API_URL" >&2; exit 1; }

echo "== 3. restore data (triggers and FK checks off, as in RESTORE.md)"
# Supabase lets `postgres` SET session_replication_role inside a session (not at connect time),
# so pg_restore writes SQL and psql applies it in one transaction after the SET.
pg sh -c 'set -e
  { echo "set session_replication_role = replica;"
    pg_restore --no-owner --data-only -f - /dump/auth.dump
    pg_restore --no-owner --data-only -n public -n private -f - /dump/daylog.dump
  } | psql "$0" -q -o /dev/null -v ON_ERROR_STOP=1 --single-transaction -f -' "$TGT"

echo "== 4. restore photos through the Storage API"
if [[ -z "${SRC_API_URL:-}" && "$SRC_DB_URL" == *"127.0.0.1:54322"* ]]; then
  SRC_STATUS="$(supa status -o env 2>/dev/null)"
  SRC_API_URL="$(envval API_URL <<<"$SRC_STATUS")"
  SRC_SERVICE_KEY="$(envval SECRET_KEY <<<"$SRC_STATUS")"
fi
if [[ -z "${SRC_API_URL:-}" ]]; then
  echo "(no SRC_API_URL: photos skipped)"
else
  SUPABASE_URL="$SRC_API_URL" SUPABASE_SERVICE_ROLE_KEY="$SRC_SERVICE_KEY" \
    node "$ROOT/scripts/backup/storage.mjs" manifest "$DUMP/storage-manifest.json"
  SUPABASE_URL="$SRC_API_URL" SUPABASE_SERVICE_ROLE_KEY="$SRC_SERVICE_KEY" \
    node "$ROOT/scripts/backup/storage.mjs" download "$WORK/photos"
  SUPABASE_URL="$TGT_API_URL" SUPABASE_SERVICE_ROLE_KEY="$TGT_SERVICE_KEY" \
    node "$ROOT/scripts/backup/storage.mjs" upload "$WORK/photos" --manifest "$DUMP/storage-manifest.json"
  SUPABASE_URL="$TGT_API_URL" SUPABASE_SERVICE_ROLE_KEY="$TGT_SERVICE_KEY" \
    node "$ROOT/scripts/backup/storage.mjs" manifest "$WORK/target-manifest.json"
fi

echo "== 5. compare"
pg psql "$TGT" -At -v ON_ERROR_STOP=1 -f - <"$ROOT/scripts/backup/row-counts.sql" >"$WORK/target-counts.txt"
status=0
if diff -u "$DUMP/row-counts.txt" "$WORK/target-counts.txt"; then
  echo "row counts: all $(wc -l <"$DUMP/row-counts.txt" | tr -d ' ') tables match"
else
  echo "row counts: MISMATCH" >&2
  status=1
fi
if [[ -f "$WORK/target-manifest.json" ]]; then
  objs() { node -e 'const m=require(process.argv[1]);console.log(m.objects.map(o=>o.name+" "+o.size).join("\n"))' "$1"; }
  if diff <(objs "$DUMP/storage-manifest.json") <(objs "$WORK/target-manifest.json") >/dev/null; then
    echo "photos: all $(node -p 'require(process.argv[1]).count' "$DUMP/storage-manifest.json") objects match (name and size)"
  else
    echo "photos: MISMATCH" >&2
    status=1
  fi
fi
policies() { pg psql "$1" -At -c "select count(*) from pg_policies where schemaname in ('public','private','storage')"; }
echo "RLS policies: source $(policies "$SRC"), restored $(policies "$TGT")"
[[ "$(policies "$SRC")" == "$(policies "$TGT")" ]] || status=1
exit $status
