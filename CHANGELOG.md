# Changelog

## Phase 1 — Foundation

- Next.js 16 (App Router, TypeScript strict), Tailwind v4, shadcn/ui scaffold.
- Supabase schema for every table in PRD §5 with RLS (four owner policies each), `updated_at` triggers,
  soft-delete columns, private `photos` bucket with per-user folder policies; generated types.
- Auth: email + password and magic link (FR §2); public sign-ups disabled; proxy rejects any session whose
  email is not `OWNER_EMAIL`; 30-day session cookies; invite / recovery links land on a set-password page.
- `GET /api/health` runs `select 1` (via `public.health_check()`), 200 `{"status":"ok"}` or 503 `{"status":"error"}`.
- Security headers: CSP, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`.
- CI: typecheck, lint, Prettier, unit tests, build, RLS test against the local Supabase stack, gitleaks.

### Assumptions

- Supabase project is in Singapore (`ap-southeast-1`), not Mumbai as the PRD states; owner chose to keep it.
  Vercel functions run in `sin1` to sit next to the database.
- Supabase CLI 3.x writes `supabase/config.jsonc` instead of `config.toml`; same settings.
- The owner invite is sent after the first production deploy so the email link opens the live app.
- `daily_summary`, `recompute_day_score()` and `ensure_day()` arrive in Phase 2 with the logic they need.
- The RLS test runs against the local Supabase stack in CI (real rows, two users), not against production.
- Seed CSVs (`docs/seed/`) are deferred to Phase 2, when they are first loaded.
- `/api/health` is reached through a `public.health_check()` RPC callable by the anon role; it returns
  the constant 1 and touches no table.
- The Vercel MCP server was not added; the existing Vercel connector and the Vercel CLI cover setup.
- Free-tier Supabase cannot customise auth email templates without custom SMTP, so admin invites use the
  default email: the link returns the session in the URL fragment, read by the client page `/auth/callback`.
  Magic links use the PKCE `?code=` flow handled server-side by `/auth/confirm`.
