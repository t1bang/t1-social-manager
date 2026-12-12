# T1 Social Manager

Plans, approves and publishes posts for the T1 brands, starting with the Iowa Music Awards.
Shared project rules: AGENTS.md, CLAUDE.md, docs/PROJECT_SPEC.md, docs/HANDOFF.md.

## How it works
- `index.html` + `ui/app.mjs`: the app. Sign in, build a schedule (or "Build IMA category posts"), **Save to queue as drafts**, then edit, approve or cancel each post in **Post queue**. Connect Meta and assign each Page/Instagram account to a brand under **Accounts and publishing**.
- Nothing publishes unless the post is **approved**, the brand has a connected account, and `LIVE_POSTING=on`.
- `api/cron.js` + `lib/worker.mjs`: the publisher. Posts each approved post when it's due. Facebook posts go out in one step; Instagram creates a container, waits for processing, then publishes. Meta refusals retry up to 3 times with backoff. If the result is unknown (timeout), the post becomes **Needs check** and is never resent automatically.
- Triggers: Vercel cron once a day (free plan limit) and `.github/workflows/publisher.yml` every 10 minutes.
- `lib/db.mjs`, `lib/migrations.mjs`: Postgres (Neon via Vercel). Migrations run automatically on first request.
- `lib/auth.mjs`: one owner account (scrypt password hash, database sessions, sign-in lockout after 5 failures in 15 minutes). The account can only be created once, from the Vercel-protected `t1-social-manager.vercel.app` address.
- Meta tokens are stored encrypted (AES-256-GCM, key in `TOKEN_KEY`) and never sent to the browser.
- `data/ima-public.json`: IMA categories and past winners. The private entrant list comes from the `IMA_ENTRANTS_JSON` setting via `api/entrants.js` (signed-in only).

## Settings in Vercel
| Setting | What it is |
|---|---|
| `NEON_DATABASE_URL` | Added automatically by the Neon database `t1-social-manager-db` (Storage tab, connection prefix NEON). `DATABASE_URL` also works |
| `TOKEN_KEY` | 32 random bytes, base64 (`openssl rand -base64 32`). Encrypts Meta tokens |
| `META_APP_ID`, `META_APP_SECRET` | From the Meta Business app (Facebook Login for Business) |
| `CRON_SECRET` | Random string; Vercel cron and the GitHub timer send it |
| `LIVE_POSTING` | `on` to allow publishing. Anything else = nothing posts |
| `IMA_ENTRANTS_JSON` | Private IMA entrant list (see `scripts/build-ima-data.mjs`) |

Meta app redirect addresses to allow: `https://t1-social-manager.vercel.app/api/meta/callback` and, once DNS works, `https://social.t1entertainment.com/api/meta/callback`.

## Develop and test
- `npm test` — unit and database tests (in-memory Postgres, fake Meta API).
- `node scripts/dev-server.mjs 3000 --as-vercel-app` — local app on an in-memory database, for clicking through.
