# Backups and restore

Daylog's data lives in one Supabase project (Postgres + the private `photos` bucket). Two GitHub Actions
workflows protect it:

| Workflow                                | When                                                           | What                                                                                                            |
| --------------------------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `.github/workflows/backup.yml` → weekly | Sunday 02:00 IST (`30 20 * * 6` UTC) and on demand             | Database dump + Storage manifest → `weekly/YYYY-MM-DD/` in `jasjustries-coder/daylog-backups` (every week kept) |
| `.github/workflows/backup.yml` → photos | Sunday 02:00 IST, right after the database dump, and on demand | Photos changed since the last run → `photos/` in the same repo                                                  |
| `.github/workflows/keepalive.yml`       | Every 3 days, 08:30 IST, and on demand                         | `select 1` through `/api/health` and through PostgREST, so the free project never pauses                        |

A failed run shows red in the Actions tab and GitHub emails the owner.

## What a backup contains

```
daylog-backups/
├─ weekly/2026-12-13/
│  ├─ daylog.dump             # pg_dump -Fc: schemas public, private, supabase_migrations (schema + data)
│  ├─ auth.dump               # pg_dump -Fc --data-only: auth.users, auth.identities (the login account)
│  ├─ schema.sql              # plain schema of public + private, for reading and diffs
│  ├─ row-counts.txt          # "schema.table|rows" for every table, to check a restore against
│  ├─ storage-manifest.json   # every photo: name, size, mimetype, updated_at
│  └─ README.txt              # dump time, pg_dump version, app commit
└─ photos/
   ├─ <user_id>/<yyyy>/<mm>/<uuid>.webp (+ _thumb.webp)   # same paths as in the bucket
   ├─ manifest.json           # bucket listing at the last photo run
   └─ last_run.txt            # the next photo run downloads only what changed after this time
```

The dumps use custom format, which is already compressed. The workflow fails if any file reaches GitHub's
100 MB limit and warns from 80 MB. The photo job skips single files over 50 MB (the bucket allows 10 MB)
and warns when the backup repo passes 800 MB.

Not in the backup: sessions and refresh tokens (sign in again), Supabase project settings (they live in
`supabase/config.jsonc`) and Vercel settings.

## Backup setup (owner, once)

1. **Backup repo.** Create a **private**, empty repo `jasjustries-coder/daylog-backups` with a README so it
   has a `main` branch:
   `gh repo create jasjustries-coder/daylog-backups --private --add-readme`
2. **Deploy key.** Make a key pair just for this (no passphrase), add the public half to the backup repo
   with write access and the private half to the app repo as a secret, then delete the local files:

   ```sh
   ssh-keygen -t ed25519 -N "" -C daylog-backup -f /tmp/daylog-backup
   gh repo deploy-key add /tmp/daylog-backup.pub --repo jasjustries-coder/daylog-backups --allow-write --title "daylog backup workflow"
   gh secret set BACKUP_DEPLOY_KEY --repo jasjustries-coder/daylog < /tmp/daylog-backup
   rm /tmp/daylog-backup /tmp/daylog-backup.pub
   ```

3. **Database URL.** Supabase → Project → **Connect** → Session pooler → copy the URI (port 5432, user
   `postgres.<ref>`), put the database password in it, save it as `SUPABASE_DB_URL` in `.env.local`, then
   push it without printing it:
   `grep '^SUPABASE_DB_URL=' .env.local | cut -d= -f2- | gh secret set SUPABASE_DB_URL --repo jasjustries-coder/daylog`
4. **API secrets** (same way, from `.env.local`): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   (keep-alive) and `SUPABASE_SERVICE_ROLE_KEY` (photos).
5. Actions → **Backup** → Run workflow → `both`; then **Keep-alive** → Run workflow. Both should go green and
   `daylog-backups` should get a `weekly/<today>/` folder and a `photos/` folder.

## Tools for a restore

- The Supabase CLI from this repo (`pnpm install`, then `pnpm exec supabase ...`) and Docker.
- Postgres 17 client tools (the server is 17; an older `pg_restore` cannot read the dump). Either
  `brew install postgresql@17` or run them in Docker. The commands below use this helper:

  ```sh
  pg() { docker run --rm -i --add-host=host.docker.internal:host-gateway -v "$PWD:/w" -w /w postgres:17-alpine "$@"; }
  ```

- A copy of the backup: `git clone git@github.com:jasjustries-coder/daylog-backups.git` and pick the newest
  `weekly/` folder (or an older one to go back in time).

### Match the schema to the dump

The restore loads **data** into a database whose schema comes from the repo migrations, so the migrations must
match the dump. List the versions the dump had and compare them with `supabase/migrations/`:

```sh
B=../daylog-backups/weekly/2026-12-13          # the backup folder to restore
cp "$B"/daylog.dump "$B"/auth.dump .
pg pg_restore --data-only -n supabase_migrations -t schema_migrations -f - daylog.dump | grep -oE '^[0-9]{14}'
ls supabase/migrations
```

If the repo has migrations the dump does not, check out the app commit from `$B/README.txt` (`source_commit`)
and move any newer migration files aside until the data is in; re-apply them afterwards with
`supabase migration up` (local) or `supabase db push` (project). If the repo is lost, `schema.sql` (or
`pg_restore --schema-only daylog.dump`) rebuilds the public and private schemas, but not the storage bucket and
its policies or the `auth.users` trigger: take those from `supabase/migrations/20261130000002_storage.sql` and
`20261130000001_schema.sql`.

### Why the data step looks like this

- Data goes in with `session_replication_role = replica`: no triggers fire (otherwise inserting the auth user
  would create a second profile and default categories) and foreign keys are not checked mid-load. Supabase
  lets `postgres` set it inside a session but not at connect time, so `pg_restore` writes SQL and `psql`
  applies it after a `SET`, all in one transaction (any error rolls everything back).
- `supabase_migrations` is not loaded: the migrations step already wrote that history.
- Sequence values come with the data.

## (a) Restore into a fresh local Supabase stack

Use this to inspect a backup or rehearse. **It replaces the local database.** To keep the everyday stack,
run `scripts/verify-restore.sh` instead: it does all of this in a throwaway stack with its own ports.

1. Start the stack with empty tables (migrations only):

   ```sh
   pnpm exec supabase start
   pnpm exec supabase db reset          # local only: drops local data, re-applies migrations + seed.sql
   ```

2. Load the data:

   ```sh
   T=postgresql://postgres:postgres@host.docker.internal:54322/postgres
   pg sh -c '{ echo "set session_replication_role = replica;"
     pg_restore --no-owner --data-only -f - auth.dump
     pg_restore --no-owner --data-only -n public -n private -f - daylog.dump
   } | psql "$0" -q -o /dev/null -v ON_ERROR_STOP=1 --single-transaction -f -' "$T"
   ```

3. Check the row counts against the backup (no output = identical):

   ```sh
   pg psql "$T" -At -f - < scripts/backup/row-counts.sql | diff "$B/row-counts.txt" -
   ```

4. Photos: download them from the backup repo copy and upload into the local bucket. `--manifest` uploads only
   the photos that existed at that backup and fails if any is missing:

   ```sh
   export SUPABASE_URL=http://127.0.0.1:54321
   export SUPABASE_SERVICE_ROLE_KEY=$(pnpm exec supabase status -o env | sed -n 's/^SECRET_KEY="\(.*\)"$/\1/p')
   node scripts/backup/storage.mjs upload ../daylog-backups/photos --manifest "$B/storage-manifest.json"
   node scripts/backup/storage.mjs manifest /tmp/restored.json   # count and total_bytes should match the backup manifest
   ```

   Photos newer than the last weekly run are not in `photos/` yet; they are listed in
   `storage-manifest.json`, and the upload names them.

5. `pnpm dev`, sign in with the owner email (the password hash came with `auth.dump`; locally the magic link
   lands in Mailpit at http://127.0.0.1:54324) and look at Today, History and Photos.

## (b) Restore into a new Supabase project

Use this when the production project is gone or broken beyond repair.

1. **Create the project** (free plan, region Singapore `ap-southeast-1` like the old one), set a strong DB
   password, and copy from the dashboard: project ref, URL, publishable key, secret key and the Session pooler
   URI. Keep them in `.env.local` only.
2. **Schema:** link and push the migrations (see "Match the schema to the dump"), then push the auth settings
   (site URL, redirect URLs, email limits) from `supabase/config.jsonc`:

   ```sh
   pnpm exec supabase link --project-ref <new-ref>
   pnpm exec supabase db push --linked --yes
   pnpm exec supabase config push      # run `config diff` first
   ```

3. **Data:** same command as (a) step 2, against the new project's session pooler URL, typed without echo:

   ```sh
   read -rs T                           # paste the session pooler URI, then Enter
   export T
   pg sh -c '...same pipeline as (a) step 2...' "$T"
   pg psql "$T" -At -f - < scripts/backup/row-counts.sql | diff "$B/row-counts.txt" -
   ```

4. **Photos:** as (a) step 4 with `SUPABASE_URL=https://<new-ref>.supabase.co` and the new secret key.
5. **Re-point the app.** Vercel → project `daylog` → replace the env vars for Production (and Preview), then
   redeploy:

   ```sh
   for k in NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_ANON_KEY SUPABASE_SERVICE_ROLE_KEY SUPABASE_PROJECT_REF; do
     vercel env rm "$k" production --yes
     grep "^$k=" .env.local | cut -d= -f2- | vercel env add "$k" production
   done
   vercel --prod
   ```

   Also update the GitHub secrets (`SUPABASE_DB_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
   `SUPABASE_SERVICE_ROLE_KEY`) the same way as in "Backup setup", and the UptimeRobot monitor if it points at
   Supabase.

6. **Check:** open the live app, sign in (old sessions are gone: the new project has new JWT keys), look at
   Today, a past day in History and a photo. Agent API tokens keep working (their hashes are in
   `public.api_tokens`). Run Backup and Keep-alive once by hand.

## When the backup repo gets big

Deleting old `weekly/` folders keeps the working tree small, but git history keeps every dump and photo. If
the photo job warns about 800 MB: move `photos/` older than a year into a GitHub release asset (2 GB per file)
or a fresh repo, then squash the backup repo's history (`git checkout --orphan fresh && git commit && git push -f`)
after making sure the newest weekly folder and the photos are safe somewhere.

## Restore test

### Tested on 2026-12-09

Scenario (a) with `scripts/verify-restore.sh` on macOS (Docker Desktop, Supabase CLI 3.4.0). Source: the local
development stack (Postgres 17.12, the owner's demo data). The script:

1. dumps the source with the **same flags as `backup.yml`**, using `postgres:17-alpine` client tools:

   ```sh
   pg_dump "$SRC" -Fc -Z 9 --no-owner -n public -n private -n supabase_migrations -f daylog.dump
   pg_dump "$SRC" -Fc -Z 9 --no-owner --data-only -t auth.users -t auth.identities -f auth.dump
   pg_dump "$SRC" --schema-only --no-owner -n public -n private -f schema.sql
   psql "$SRC" -At -v ON_ERROR_STOP=1 -f scripts/backup/row-counts.sql > row-counts.txt
   ```

2. starts a fresh, separate Supabase stack (`project_id` `daylog-restore-test`, ports 554xx, db/auth/rest/storage
   only) that applies all 11 repo migrations;
3. loads `auth.dump` and `daylog.dump` (public, private) with the `session_replication_role = replica` pipeline
   above;
4. downloads every photo from the source bucket with `storage.mjs download`, uploads them with
   `storage.mjs upload --manifest`, and lists the restored bucket;
5. compares, then stops and deletes the throwaway stack.

Result (exit code 0):

```
== 1. dump the source (same flags as backup.yml)
-rw-r--r--  auth.dump        2693
-rw-r--r--  daylog.dump    371935
-rw-r--r--  row-counts.txt    667
-rw-r--r--  schema.sql     144568
== 2. start a fresh throwaway Supabase stack (daylog-restore-test, ports 554xx) with the repo migrations
== 3. restore data (triggers and FK checks off, as in RESTORE.md)
== 4. restore photos through the Storage API
manifest: 19 objects, 88093 bytes
download: 19 of 19 changed objects (88093 bytes); 0 skipped over 52428800 bytes
upload: 19 objects into bucket photos
manifest: 19 objects, 88093 bytes
== 5. compare
row counts: all 32 tables match
photos: all 19 objects match (name and size)
RLS policies: source 110, restored 110
== stopping throwaway stack daylog-restore-test
```

The 32 tables are every table in `public` and `private` plus `auth.users` and `auth.identities`, for example
`public.tasks` 389, `public.meal_items` 280, `public.offline_ops` 587, `public.workout_sets` 156,
`public.photos` 5, `auth.users` 1. Two things the first attempt taught, now built in: passing
`session_replication_role` through `PGOPTIONS` fails on Supabase ("permission denied to set parameter"), so it
is set inside the session; and the local Homebrew `pg_dump` is 16, which cannot dump a 17 server, so the client
tools run in `postgres:17-alpine`.

Scenario (b) has not been run: it needs a second Supabase project. The data and photo steps are the same
commands against a different URL.
