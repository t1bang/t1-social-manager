# Shared development log
Append dated entries after each task; include agent, branch/commit, changes, tests, blockers, next action. Keep secrets out.
## 2026-12-12 — ChatGPT
- Product requirements consolidated from conversation; design mockups approved in direction, with official logos and no added crowns/brush fonts.
- GitHub repository verified public with write access; Vercel project exists, latest reported production deployment READY, custom domain assigned/verified but DNS misconfigured.
- No application code changes or live publishing tests performed in this handoff.
- Next: inspect existing source and integrations, confirm DNS, secure dashboard, implement IMA-first scheduling and brand UI. Import approved public assets only. Owner to supply private media through secure storage.


## 2026-12-12 — ChatGPT — Music campaigns
Added docs/MUSIC_CAMPAIGNS.md with King Chalmers rollout, reusable song checklist and weekly programming alignment. Requirements only; no code or tests. Next: collect tracklist, target dates and asset status; implement persistent campaign records.

## 2026-12-12 — Claude — Code audit and merge
- Branch: `claude/merge-ima-auto-posting` (PR into `main`). Supersedes PR #1.
- Audit: full findings in `docs/AUDIT-2026-12-12.md`. The working app had been living only on branch `ima-auto-posting` (Dec 7), which production ran; `main` had docs + the old static planner.
- Change: merged `ima-auto-posting` into `main` with owner approval. No conflicts; all docs from `main` kept (AGENTS, CLAUDE, spec, MUSIC_CAMPAIGNS, resources). App files are identical to what production ran. Vercel production to deploy from `main`.
- Tests: `npm test` 8/8 pass after merge. Live checks (before merge) on t1-social-manager.vercel.app: `/api/entrants` returns the artist list; `/api/meta/login` reports Meta app ID/secret missing. No live publishing tested.
- Vercel env: only `IMA_ENTRANTS_JSON`. DNS for social.t1entertainment.com still misconfigured.
- Blockers: no admin sign-in (custom domain would expose `/api/publish`), no database, Instagram cron reads a static empty file, Meta app not created.
- Next (proposed split): ChatGPT — branding pass with official logo files once supplied. Claude — admin sign-in + database + real scheduling queue, then Meta connection and one end-to-end test post. Coordinate in this file before starting overlapping work.
- Owner question open: is IMA voting on TikTok comments (one video, all categories) or iowamusicawards.com/vote?
- Deployed 2026-12-12: PR #2 merged (8208a46). Production deployment `dpl_8Je6Ke6qhYeVgSeAwU44ELUdv1jc` built from `main`, READY, aliased to t1-social-manager.vercel.app and social.t1entertainment.com. Verified live: planner page, `/data/ima-public.json` (34 categories), `/api/meta/login`. Pushes to `main` did not auto-deploy, so deploy manually (Vercel dashboard or API) until the Git auto-deploy setting is checked in the Vercel dashboard. Branch `ima-auto-posting` is now fully in `main`; don't commit to it.


## 2026-12-12 — ChatGPT — Branding and music design
- Branch chatgpt/branding-music-design, based on current main after PR #2.
- index.html: red/black/white responsive styling, condensed font stack, gold IMA accent, focus and disabled states; existing module script preserved byte-for-byte. Official logo files pending; text header only.
- docs/MUSIC_CAMPAIGNS.md: proposed logical data model, UX and acceptance checks; no database migration or implementation.
- Verification: compared module script before/after; no browser or npm tests run in this environment. Review PR before merge; manual deployment after merge when coordinated.
- No changes to api/, lib/, vercel.json, DNS or production. Claude owns auth/database/queue/Meta. Do not enable DNS until auth is verified.
## 2026-12-12 — Claude — Logos and mockups
- Branch: `claude/resources-logos-mockups` (PR). Added owner-supplied official logos to `resources/logos/` and concept mockups to `resources/mockups/`, with an inventory table in `resources/README.md`.
- Held back the "revised concept" mockup: it contains child/family imagery, which stays out of this public repo per AGENTS.md.
- Still needed from the owner: official IMA gold logo, Iowa Summer Jam, DJ Tone Da Boss and Big Bang Foundation logos.
- For ChatGPT: the header can now use `resources/logos/t1-entertainment.png`. Mockups are reference only; their numbers are fictional.

## 2026-12-12 — Claude — Sign-in, database, queue, publisher, Meta storage
- Branch: `claude/auth-db-queue` (based on `chatgpt/branding-music-design`, so it includes PR #3). PR to `main`.
- Reviewed PR #3: npm 8/8, browser check desktop 1280px and mobile 390px, IMA builder OK, no console errors. Approved; owner to merge (auto mode blocked Claude from merging another agent's PR).
- Added: `lib/db.mjs` + `lib/migrations.mjs` (Postgres/Neon, auto-migrations, music schema from ChatGPT's proposal with changes listed in `docs/DATA_MODEL.md`); `lib/auth.mjs` + `api/auth/*` (one owner, setup only from the Vercel-protected address, scrypt, DB sessions, lockout); `lib/queue.mjs` + `api/posts.js` (drafts, approval rules, edit → back to draft, dedupe); `lib/worker.mjs` + `api/cron.js` (atomic claim, retries, needs_check, Instagram processing step); `lib/secrets.mjs` (AES-GCM tokens); `api/accounts.js`; Meta callback now stores tokens encrypted and shows nothing; `api/publish.js` is check-only; `ui/app.mjs` (sign-in, Save to queue, queue, accounts); `.github/workflows/publisher.yml` (every 10 min); `scripts/dev-server.mjs`.
- index.html: added sign-in panel, account bar, queue and accounts sections, `window.t1Draft`, mobile card layout for tables. ChatGPT: styling of these sections is yours; please keep element IDs used by `ui/app.mjs`.
- Removed `data/schedule.json` (replaced by the database queue).
- Tests: `npm test` 22/22 (PGlite database, fake Meta API: auth, lockout, cross-site block, dedupe, approval rules, family/Instagram block, publish once under parallel runs, Reel processing, retry/backoff, needs_check, stale lock). Browser: full flow on local dev server (setup, save 68 drafts, approve, sign out/in), desktop and 390px.
- Not deployed to production: it needs the database first, or the app would show "database not connected".
- Owner actions needed: (PRs #3, #4, #5 merged with owner approval); add Neon Postgres in Vercel (Storage); Claude then sets TOKEN_KEY/CRON_SECRET, deploys, owner creates the account on t1-social-manager.vercel.app; Meta app creation.
- Next for ChatGPT: Music tab UI against the API contract in `docs/DATA_MODEL.md`; use `resources/logos/t1-entertainment.png` in the header (PR #4).
- Next for Claude: music API, then Meta end-to-end test once the app exists.
- Preview deployed (not production): t1-social-manager-git-claude-auth-db-queue-t1-bang.vercel.app (dpl_AG6GmxqbN62kh3QRNJQeg3oQTTBj), READY. Verified on Vercel: `/api/auth/session` reports database not connected; `/api/posts` returns 503 DB_MISSING; static UI served.

## 2026-12-12 — Claude — Database connected
- With owner approval, created Neon Postgres `t1-social-manager-db` (Free plan, Washington D.C./iad1, no Neon Auth) and connected it to the project for Production and Preview with prefix `NEON` (so `NEON_DATABASE_URL`, no per-deployment branches). Set `TOKEN_KEY` and `CRON_SECRET` (sensitive) in Vercel.
- Branch `claude/neon-env-name`: `lib/db.mjs` reads `NEON_DATABASE_URL` too. npm test passes.
- Deployed to production 2026-12-12: dpl_JgKihAzJHt1qK56BWKKBHqqSzb2R from main (1dea65c), READY. Verified live: `/api/auth/session` database true, setup needed (tables created); `/api/posts` 401 without sign-in. Next: owner creates the account at t1-social-manager.vercel.app, then Meta app setup.

## 2026-12-12 — Claude — Dashboard look (owner request)
- Owner disliked the plain look and chose the "desktop dashboard" mockup (`resources/mockups/desktop-dashboard.png`) and asked Claude to build it. Branch `claude/dashboard-look`.
- `index.html` is now an app shell: sidebar (Dashboard, Calendar, Create, Queue, Accounts; Songs/Clips/Trends/Analytics/Assistant marked "Soon"), brand bar with official logos (T1, Tone Da Boss) and wordmarks for brands without supplied logos, user chip. Mobile: bottom tab bar.
- New `assets/app.css` (replaces the inline styles from PR #3), self-hosted Anton + Inter (OFL) in `assets/fonts/`, trimmed logos in `assets/brand/`.
- New `ui/dashboard.mjs`: view routing, brand filter, stat cards, IMA countdown (Mar 7 2027; voting closes Dec 31; nominees Jan 7 — from PROJECT_SPEC), month mini-calendar with brand dots, weekly programming, next 5 posts, needs-attention list, setup checklist, full calendar view. All numbers come from the queue; engagement shows an empty state until Meta is connected — no sample metrics.
- Planner script and all element IDs used by `ui/app.mjs` unchanged.
- Tests: npm test passes; browser check on local dev server (sign-in, build/save 68 IMA drafts, approve, dashboard, brand filter, calendar, create, queue) at 1440px and 390px, no console errors.
- ChatGPT: Music tab should plug into this shell as a new `.view` with a sidebar link (replace the "Songs · Soon" item).
- Merged PR #7 with owner approval and deployed to production (dpl_Hg4GTkhTh85koAXSdv87Cbi6UGEk, main 31e817b), READY. Verified live: new dashboard files served; database connected; owner account exists.

## 2026-12-12 — Claude — Account map from owner
- Added "Account map" to docs/PROJECT_SPEC.md: which Facebook Pages, Instagram, TikTok, Threads, X and YouTube accounts the app must post to, and what each platform allows. Personal Facebook profile can't be automated. TikTok and YouTube need app audits before posts are public; X needs paid API billing.
- Pending code (Claude): rename brand "Big Bang" to "Big Bang Foundation"; widen `social_accounts.platform` / `posts.platform` for tiktok, threads, x, youtube when those integrations start; let one account serve more than one brand if the owner says @djtonedaboss covers both Tone Da Boss and DJ Tone Da Boss.

## 2026-12-12 — Claude — Shared accounts across brands
- Branch `claude/shared-accounts`. Owner: @djtonedaboss posts music as Tone Da Boss (artist) and DJ flyers/dates as DJ Tone Da Boss.
- Migration 3: `brand_accounts` table (one account → many brands; one account per brand per platform); "Big Bang" → "Big Bang Foundation". Worker, queue, accounts API and Meta callback use it. Callback auto-maps the owner's four Instagram handles.
- UI: Accounts screen uses brand checkboxes per account; planner brand list now includes DJ Tone Da Boss and Big Bang Foundation; brand tile renamed.
- `scripts/dev-server.mjs --seed-accounts` adds fake accounts for local UI checks.
- Tests: npm test 25/25 (new: shared-account publishing through @djtonedaboss for both brands with each brand's own Facebook Page token; conflict when a brand already has an account on that platform). Browser: Accounts screen desktop + 390px.

## 2026-12-13 — Claude — Phone menu on top
- PR #8 (shared accounts, Big Bang Foundation) merged with owner approval and deployed.
- Owner request: on phones the menu (Dashboard, Calendar, Create, Queue, Accounts) sits at the top, above the brand tiles, instead of a bottom tab bar. CSS only (`assets/app.css`, max-width 900px): sidebar becomes a sticky 64px top bar; brand bar sticks right under it. Desktop unchanged.
- Tests: npm test passes; browser check at 390px (sticky positions verified after scrolling) and 1440px.
- Merged PR #9 with owner approval; production deploy dpl_GLQm44xHJ99FLMShhQGdaLKxPTye (main af40208), READY; verified new phone CSS is served.

## 2026-12-13 — Claude — Carousel posts and IMA Winner Spotlights
- Branch `claude/winner-spotlight-carousels`. Owner asked to put the Winner Spotlight carousels (24 artists) into the app, one per day.
- Migration 4: `posts.media_urls` (jsonb list) and `media_type` 'carousel'. A post with 2+ picture links is a carousel; one link works as before. Dedupe key only changes for carousels, so existing posts keep their keys.
- `lib/meta.mjs`: Instagram carousel = one child container per picture (`is_carousel_item`), then a `CAROUSEL` container, then the usual status check and `media_publish`. Facebook = each picture uploaded with `published=false`, then one `/feed` post with `attached_media`. Checks: 2–10 pictures, all https, pictures only.
- `ui/app.mjs`: queue shows "Carousel · N pictures" with thumbnails; editor edits the picture list (one link per line). New Queue button "Add IMA Winner Spotlights" loads `data/winner-spotlights.json` and saves it as drafts (owner still approves each).
- Content: 65 public promo slides in `media/winner-spotlights/` (made from iowamusicawards.com photos), served from https://social.t1entertainment.com/media/winner-spotlights/ — the custom domain is the only address without Vercel Authentication, so Meta can only fetch from there. Schedule: Iowa Music Awards brand, Instagram + Facebook, noon Central daily Dec 14 2026 – Jan 6 2027; captions have 5 hashtags; January captions say "Tickets" instead of the Dec 31 submission deadline.
- Tests: npm test 28/28 (new: carousel drafts and approval checks, Instagram carousel and Facebook multi-picture publishing with the fake Meta API, Winner Spotlight list validity). Browser: local dev server at 1440px and 390px — button adds 48 drafts once (second click adds 0), thumbnails and editor work, no console errors.
- Not tested live: no Meta app yet, so no real carousel has been published. Nothing posts until the owner approves, Meta is connected and LIVE_POSTING=on.
- Next: owner taps "Add IMA Winner Spotlights" on the Queue screen and approves; first live carousel should be watched as the end-to-end test.

## 2026-12-14 — Claude — Ideas board
- Branch `claude/ideas`. Owner asked for an ideas list he can sort into lists, give a date, and turn into posts.
- Migration 5 `ideas` table; migration 6 seeds his Dec 14 ideas: Alphanumeric Flow full video (today 6 PM, all platforms, tag @dstreetmc); POP STAR rollout (upload + release date task, teaser photos with Azonte, video snippet + artwork with release date, Story Time clip with Azonte); Victory Lap (new lyric video — tag Stevie Stone for the remix; Kansas City throwback same day as the lyric video).
- `lib/ideas.mjs`, `api/ideas.js` (GET/POST/PATCH/DELETE, `{action:'to_queue'}`), `ui/ideas.mjs`, new Ideas view + sidebar/phone menu item, dashboard "Ideas coming up" panel, dated ideas shown dashed on the calendar.
- Platforms TikTok/YouTube/X/Threads can be chosen on ideas but are reported as "post by hand" until those integrations exist.
- Tests: npm test 34/34 (new tests/ideas.test.mjs). Browser: local dev server 1440px and 390px — add, edit date, send to queue (2 drafts + manual list), queue refreshes, calendar shows idea, no console errors.
- Open owner inputs: POP STAR release date; Instagram handles for Azonte and Stevie Stone; Victory Lap lyric video date.
- ChatGPT: the planned Music tab can link songs to these idea lists later; no change needed now.
- Merged PR #12 with owner approval; production deploy dpl_CWVPksZtqiGpxhXg1kG7GHvpC7CU (main e843c1c), READY; verified ideas UI served and /api/ideas answers (sign-in required, migrations 5–6 applied without error). Owner is considering a Christmas (Dec 25) release for POP STAR; plan being made in a separate chat.
## 2026-12-13 — Claude — Winner Spotlights: collab invites, tags, songs
- PR #10 merged with owner approval and deployed (dpl_AjitWWSDr9v6QMyM82JAjTYegXQm, main dca96c1); verified a slide loads publicly from social.t1entertainment.com/media/winner-spotlights/.
- Branch `claude/spotlight-collabs-tags`. Owner wants each artist collaborated with, tagged on every post, and their (award-winning) song used. Owner chose to keep carousels (not Reels).
- Migration 7: `posts.people` jsonb [{name, instagram, facebookPageId, collaborator}]. Instagram: `collaborators` (max 3) on the post, `user_tags` on the cover slide (images/carousels) or Reel. If Instagram refuses them (bad/private username), the worker posts again without them and keeps a "Posted without collaborators/tags" note on the post. Facebook: each @username in the caption becomes a Page mention `@[page id]` when the Page ID is known, otherwise the artist's name (needs Meta's Page Mentioning feature for links).
- Songs: Instagram's API only adds music to Reels (Audio API, June 2026), never to pictures or carousels. Each spotlight stores its song in `source.song`, adds a 🎵 line to the caption, and the queue says to post from the Instagram app to add the artist's sound.
- `createPosts` with `refresh: true` updates queued drafts/approved/failed posts with the same brand, platform and category (back to draft) instead of adding copies; the Queue button is now "Add or update IMA Winner Spotlights".
- Tests: npm test 31/31 (new: collaborators/tags on carousel, Facebook mention/name swap, refused-collaborator fallback, refresh). Browser: local dev server 1440px + 390px; second tap updates 48, no console errors.
- Missing Instagram usernames (no tag/collab until added in the queue editor): Monica Austin, Jaianna, Dan Medeiros, DJ Commando, Rahlan Kay, Pork Tornadoes, Sound Box, JMR Images, DJ VerbaTIM, Sten Joddi, Carlos Capdevila. No artist Facebook Page IDs yet.
- 2026-12-14: PR #11 merged with owner approval (main 6bc3b12) and deployed to production (dpl_4teNykmWKoGEDR1b1W8ZARGRCgFG). Migration 7 numbered after the Ideas board's 5–6. Verified: social.t1entertainment.com loads, /data/winner-spotlights.json has refresh + people + songs, no runtime errors in the 15 minutes after deploy. Owner still needs to tap "Add or update IMA Winner Spotlights" and approve; the first spotlight is set for Dec 14 at noon.
## 2026-12-15 — Claude — Winner Spotlights: 10 more Instagram handles
- Branch `claude/spotlight-handles`. Data-only change to `data/winner-spotlights.json` (no code or schema change).
- Found and checked on Instagram (profile name/bio matches the IMA winner): Jaianna @jaiannacarlene (bio: "2X winner + 3X nominee for IMA's"), Dan Medeiros @therockstardan (The DAN MEDEIROS Project), DJ Commando @iamdjcommando (Troy Williams, Core DJs Iowa), Rahlan Kay @rahlankay, The Pork Tornadoes @the_pork_tornadoes (verified), The Sound Box Recording Studio @tsbstudio, JMR Images @jmr_images (Jason Rubin, live-music photographer), DJ VerbaTIM @djverbatim (Tim Frazier, Energy Wave Entertainment), Sten Joddi @stenjoddi (verified), Carlos Capdevila @carloscap59 (his own page; band page is @starsintoledorock).
- Klazik stays @klazified (verified artist page); @jolemiproductions is his photography business.
- Still no Instagram for Monica Austin (Facebook only: facebook.com/MonicaAustinMusic; monicaaustinmusic.com has lapsed to a spam site). No artist Facebook Page IDs yet.
- Owner must tap "Add or update IMA Winner Spotlights" again after deploy so queued drafts pick up the new people/captions (refresh mode).
- Tests: npm test passes (spotlight-list validity covers the new usernames).
