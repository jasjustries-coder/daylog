# daylog
daylog is for daily activities tracking and analytics

## Lighthouse (local only)

`pnpm lighthouse` checks the PRD §7 performance targets (mobile performance ≥ 90, accessibility ≥ 95, Today
client JS ≤ 200 KB gzipped) against a production build on the local Supabase stack. It never touches production.

Needs Node 24 or newer, the local stack running (`pnpm exec supabase start`), port 3115 free, and Google Chrome
(or Playwright's Chromium). It cleans and rebuilds `.next-e2e` with the e2e env, serves it on port 3115, signs in
as the local e2e test owner (same as the Playwright setup; reads one existing meal for `/meal/<id>`, writes
nothing else), audits `/`, `/plan`, `/history`, `/insights`, `/meal/<id>`, `/settings` and `/login` with the
mobile preset and default simulated throttling, and prints one line per page:

```
/          perf 92  a11y 100  bp 100  LCP 3318ms  TBT 5ms  CLS 0  JS 229.7 KB page / 229.7 KB all
```

"JS page" is the gzipped transfer of the scripts the page's HTML loads; "all" adds lazy chunks and prefetches
seen during the audit. It exits with 1 when a page misses a target. Takes about two minutes.

Options: `--skip-build` (reuse the last build), `--runs=3` (median of three), `--pages=/,/meal`,
`--scheme=dark` (default light). HTML and JSON reports go to `.lighthouse/` (gitignored).

Scores depend on the machine (Lighthouse simulates a mid-range phone from the local CPU timings), so it is not in
CI; a phone check stays part of each phase.
