# Data model (implemented) — Claude, 2026-12-12
Source of truth: `lib/migrations.mjs`. Postgres (Neon). Times stored UTC (`timestamptz`), shown in America/Chicago. Single owner, so rows are scoped by `brand_id`, not `owner_id`.

## Core (migration 1)
- `brands(id slug, name)` — seeded: iowa-music-awards, t1-entertainment, tone-da-boss, dj-tone-da-boss, iowa-summer-jam, big-bang. Add Talking Top Tier etc. with a new migration when needed.
- `admins`, `sessions` (only SHA-256 of the session token), `login_attempts`.
- `social_accounts(platform facebook|instagram, external_id, name, username, facebook_page_id, brand_id, token_enc)` — one account per brand per platform; token encrypted; never returned by any API.
- `posts` — the scheduling queue. `status`: draft → approved → publishing → (processing, Instagram only) → published; side states failed, needs_check, canceled. `dedupe_key` (unique) stops the same post being queued twice. `source` jsonb keeps planner context (category, song). `contains_family` blocks Instagram. `media_asset_id` optional link to the library.
- `publish_attempts` — every Meta call per post, success or error.

## Brand ↔ account map (migration 3)
- `brand_accounts(brand_id, platform, account_id)`, primary key (brand_id, platform): each brand has at most one account per platform, but one account can post for several brands (owner: @djtonedaboss posts for Tone Da Boss and DJ Tone Da Boss). Replaces `social_accounts.brand_id` (now unused).
- Meta callback auto-maps Pages by exact brand name and Instagram accounts by the owner's handle list (`INSTAGRAM_BRANDS` in `api/meta/callback.js`). The owner can change ticks on the Accounts screen.

## Carousels (migration 4)
- `posts.media_urls` jsonb list of picture links (2–10) and `media_type = 'carousel'`; `media_url` keeps the first picture. Instagram publishes a CAROUSEL container; Facebook uploads pictures unpublished and makes one feed post with `attached_media`.

## Ideas board (migrations 5–6)
- `ideas(title, notes, list_name, brand_id, kind post|task, platforms text[] of facebook/instagram/tiktok/youtube/x/threads, due_date, due_time, same_day_as → ideas, caption, tags, media_urls, status idea|queued|done|dropped, sort_order)`.
- "Same day as": an idea can follow another idea's date (one level only; the target must have its own date). Effective date/time is computed in `lib/ideas.mjs`.
- Send to queue: creates Facebook/Instagram drafts through `createPosts` (source.idea = idea id, source.group = list name); other platforms are reported as manual. Idea status becomes `queued`.
- Migration 6 seeds the owner's Dec 14 ideas (Alphanumeric Flow, POP STAR rollout, Victory Lap) with fixed ids.

## People on a post (migration 7)
- `posts.people` jsonb list of {name, instagram, facebookPageId, collaborator}. Instagram gets collaborators (max 3) and user tags on the cover slide; Facebook gets Page mentions (`@[id]`) or the plain name. Songs for picture posts live in `source.song` (display only; Instagram can't attach music to pictures).

## Music (migration 2) — review of ChatGPT's proposal in docs/MUSIC_CAMPAIGNS.md
Accepted, with these changes:
1. `owner_id` dropped everywhere (one owner); `brand_id` used instead on albums, songs and media_assets.
2. Added `artists(name, instagram, tiktok, contact_private)` so `song_features.artist_id` has a target; contacts stay server-side.
3. `template_tasks.repeat_kind`: none | verse | weekly | count (replaces "reel"; "3 reels" = count with required_count 3). Added `required boolean`.
4. `campaigns.template_version` snapshots the template version; CHECK enforces exactly one of song_id / album_id.
5. `campaign_tasks.skip_approved` records owner approval for skipped tasks (progress excludes a skipped task only when true). Unique (campaign_id, template_task_id, occurrence_key).
6. `media_assets.privacy_class`: public | unreleased | family | private; `rights_status`: unknown | owned | licensed | permission_needed | not_allowed; `platform_allowlist text[]`. Approval of a post linked to an asset is refused when private, family-on-Instagram, not_allowed, or outside the allow list (tested in `lib/queue.mjs`).
7. `campaign_post_links(task_id, post_id)` links tasks to queue posts, as proposed. Publishing state lives only in `posts`.
8. Album milestones are not stored as counters; derive them from completed tasks/linked assets, as proposed.

Tested: one-target CHECK and unique occurrences (`tests/server.test.mjs`).

## API contract for the Music tab (next, Claude builds; ChatGPT builds the UI)
All JSON, signed-in owner only, same-site only.
- `GET /api/music/albums`, `POST /api/music/albums`, `PATCH /api/music/albums` — albums with progress.
- `GET /api/music/songs?album=&status=`, `POST`, `PATCH` — songs with verses, features, campaign progress.
- `POST /api/music/campaigns {songId|albumId, templateId, startDate?, targetDate?}` — generates tasks (verse, count, weekly occurrences in Central dates).
- `PATCH /api/music/tasks {id, status, notes, skipApproved?}`; `POST /api/music/tasks/link {taskId, postId}`.
Until those exist, the UI can be built against this contract with sample data that is clearly marked as sample.
