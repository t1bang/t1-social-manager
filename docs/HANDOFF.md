# Shared development log
Append dated entries after each task; include agent, branch/commit, changes, tests, blockers, next action. Keep secrets out.
## 2026-12-12 — ChatGPT
- Product requirements consolidated from conversation; design mockups approved in direction, with official logos and no added crowns/brush fonts.
- GitHub repository verified public with write access; Vercel project exists, latest reported production deployment READY, custom domain assigned/verified but DNS misconfigured.
- No application code changes or live publishing tests performed in this handoff.
- Next: inspect existing source and integrations, confirm DNS, secure dashboard, implement IMA-first scheduling and brand UI. Import approved public assets only. Owner to supply private media through secure storage.

## 2026-12-12 — Claude
- Branch: `claude/code-audit-2026-12-12` (docs only, no code changed).
- Audited code and deployment; full findings in `docs/AUDIT-2026-12-12.md`.
- **Important:** the working app is on branch `ima-auto-posting` (Dec 7, Claude), which production runs. It was never merged to `main`; `main` only has docs + the old static planner. Don't deploy `main` to production until the branch is merged.
- Tests: `npm test` on `ima-auto-posting` 8/8 pass. Live checks on t1-social-manager.vercel.app: `/api/entrants` returns the artist list (26 categories); `/api/meta/login` reports Meta app ID/secret missing. No live publishing tested.
- Vercel env: only `IMA_ENTRANTS_JSON` set. DNS for social.t1entertainment.com still misconfigured (no records found).
- Blockers: no auth (custom domain would expose `/api/publish`), no database, Instagram cron reads a static empty file, Meta app not created.
- Next: merge `ima-auto-posting` into `main` and set production branch to `main`; add admin sign-in + database; connect Meta and test one post end-to-end. Owner to confirm whether IMA voting runs on TikTok comments or iowamusicawards.com/vote.
