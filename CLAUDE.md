# Daylog — agent rules

Daylog is a private, single-user PWA to plan each day, log what happened, and see what works. The full spec is `docs/PRD.md`; requirement IDs (FR-*) come from it.

## Repo layout

```
daylog/
├─ app/                     # Next.js routes (App Router)
│  ├─ (auth)/login/
│  ├─ (app)/page.tsx        # Today
│  ├─ (app)/plan/  reflect/  history/  day/[date]/  insights/  settings/
│  ├─ (app)/workout/[id]/  meal/[id]/
│  ├─ api/health/           # keep-alive target
│  ├─ api/v1/               # REST API for agents and scripts
│  └─ api/mcp/              # MCP server for Claude Code and other agents
├─ components/              # ui/ (shadcn), today/, gym/, food/, charts/
├─ lib/                     # supabase clients, day.ts, score.ts, calories.ts, offline-queue.ts, services/ (shared by UI, API and MCP)
├─ supabase/
│  ├─ migrations/           # SQL, one file per change
│  └─ seed.sql              # generated from docs/seed/*.csv
├─ docs/                    # PRD.md, RESTORE.md, seed/
├─ tests/                   # unit/ (Vitest), e2e/ (Playwright)
├─ .github/workflows/       # ci.yml, backup.yml, keepalive.yml
├─ CLAUDE.md
└─ CHANGELOG.md
```

## Conventions

- Server components by default; client components only for interactive parts.
- Mutations through server actions that validate with Zod and return typed results.
- Database changes only through migration files, never by editing in the Supabase dashboard.
- Small commits referencing FR IDs (`feat(gym): set logging FR-GYM-3`). Work on a branch per phase; merge to `main` when the phase checks pass.
- Every pure function in `lib/` gets unit tests; every P0 flow gets one Playwright test.
- Settings: timezone `Asia/Kolkata`, day starts at 04:00 (`day_start_hour = 4`); units kg, cm, kcal, 24-hour time.

## Guardrails

- Never commit `.env*` files or print secret values in logs, commits or chat.
- Never type passwords, the secret key or DB connection strings into websites, chat, logs or commits. Push secrets only through the official CLIs (`vercel env add`, `gh secret set`), reading from `.env.local` without printing values. Pause for the owner whenever a login, password prompt or browser approval appears.
- Never run destructive SQL (`drop`, `truncate`, mass `delete`) against the production project. Test against the local Supabase stack first.
- Do not add paid services, paid plan upgrades, analytics or third-party scripts.
- Stop at the end of each phase, report what was built, what is deployed and what failed, and wait for the owner's go-ahead.
- If a requirement is unclear, choose the simplest option that fits the PRD, note it in `CHANGELOG.md` under "Assumptions", and continue.
- No AI attribution in commits, PRs, code comments or docs.
