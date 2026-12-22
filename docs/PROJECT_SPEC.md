# T1 Social Manager — product specification
## Design
Red, black, white; clean bold condensed typography, intuitive mobile-first UI, hip-hop feel. Official T1, Tone Da Boss, Talking Top Tier and other supplied logos; no added crowns, brush fonts or invented logos. Use official IMA gold logo/trophy. Mockups are visual references only; all example metrics, dates and bookings must be replaced with real data.
## Brands
Iowa Music Awards (priority), T1 Entertainment, Tone Da Boss artist, DJ Tone Da Boss; later Iowa Summer Jam. Also Talking Top Tier, Whiskey content, Big Bang Arcade and Foundation.
## Weekly programming
Monday New Music Mondays + WWE Raw reactions during/after show; Tuesday Talking Top Tier Tuesdays; Wednesday Whiskey Wednesdays / whiskey of the week; Thursday Throwback Thursday; Friday Waterfree Friday; Saturday Saturdays Night Main Event; Sunday Story Time Sunday.
## Daily platform rules
Facebook: 1 song, 1 performance, 1 personal, 1 question. Instagram: 1 promo picture, 1 reel, 1 positive quote; NO Nyah content, including collabs. TikTok: 1 song, 1 performance, 1 Tone/Nyah item. X and Threads: Marvel, WWE, music and live conversation. Allow approved cross-brand collaborations; avoid duplicate posts. Keep family content private until approved, avoid location/school details.
## Campaigns
IMA daily through March 7 2027 (venue not signed as of Dec 12); IMA Winner Spotlight carousels (past winners, 2–4 slides each) daily at noon Dec 14 2026 – Jan 6 2027, Instagram + Facebook; fan voting/submissions deadline Dec 31 2026; nominees Jan 7 planned. DJ monthly calendar, weekly promo and day-of-event promo. Big Bang Arcade/Foundation 3–5 posts weekly, plus daily arcade video ideas/clip planning; confirm whether daily publishing or inventory target. Games, recaps, positive community content.
## Content library
Tone Chronicles, Rapper Turnt Wrestler, Marvel movies with daughter, Teaching Nyah daily, rapping footage, performances, Azonte and Young Creatives, podcasts, lyric videos, karaoke videos, arcade, DJ and foundation. Track source, brand, rights, privacy, duration, transcript, tags, last used, platform eligibility, clip status and storage link. Suggest repurposing, trim/crop, captions, vertical clips and lyric/karaoke workflows. Do not imply editing or publishing works until implemented.
## Features
Multi-brand dashboard, daily assistant asking about new gigs, weekly clip planner, calendar (week/month/list), post composer, drafts/approval/scheduling/publishing, recurring templates, goals and engagement feedback, trending topics with sources and freshness, song catalog and upcoming releases, release promotion ideas and checklist (lyrics, recording, mix/master, artwork, metadata/credits, distribution, teasers, lyric/karaoke, release and follow-up). Canva import where supported. Platform integrations Facebook/Instagram first, TikTok, YouTube Shorts, X, Threads subject to API permissions. Track actual publishing results, failures, retries, prevent duplicates. Analytics based on connected data only.
## Infrastructure
Existing Vercel project t1-social-manager. Custom domain social.t1entertainment.com assigned and ownership verified; DNS misconfigured at last check. Recommended GoDaddy CNAME social -> 56ca13e8b0b0d7d0.vercel-dns-017.com. Verify after DNS update. Repo public; private storage for sensitive media. Admin authentication required before exposing private dashboard. Inspect existing stack before changing it.
## Delivery order
1. Audit existing code and deployment, secure auth, verify DNS.
2. Brand UI, calendar, recurring rules, content inventory and assistant.
3. IMA publishing integration and approved scheduling; then other brands.
4. Clip tools, song campaigns, analytics and trends. Test each integration end-to-end.
## Implementation status (2026-12-12, Claude)
Owner sign-in, Postgres database, post queue with owner approval, publisher worker (Facebook Pages, Instagram incl. Reels) and server-side Meta token storage are built and tested locally (see docs/DATA_MODEL.md). Waiting on: Neon database in Vercel, TOKEN_KEY, Meta app, CRON_SECRET, then one end-to-end test post. Approval rule: every post must be approved by the owner; editing an approved post sends it back to draft.

## Account map (owner, 2026-12-12)
| Platform | Accounts | How it can post |
|---|---|---|
| Facebook Pages | Tone Da Boss; DJ Tone Da Boss; T1 Entertainment; Iowa Music Awards; Iowa Summer Jam; Big Bang Foundation | Meta Pages API (built). Needs the Meta app and each Page approved in Connect Meta. |
| Facebook personal profile | Tone D. Boss (personal) | Not possible by API (Meta removed profile posting in 2018). Owner has Instagram @djtonedaboss set to auto-share to this profile, but Instagram's auto-share reportedly does not fire for API-published posts — verify with the first live test; if it doesn't, the app shows a "share to personal Facebook" reminder for those posts. |
| Instagram | @djtonedaboss; @t1entertainment; @iowamusicawards; @iowasummerjam | Instagram Graph API (built). Each must be a Business/Creator account linked to one of the Facebook Pages above. @djtonedaboss posts for both: music posts are made under the Tone Da Boss (artist) brand, DJ flyers and dates under DJ Tone Da Boss. |
| TikTok | Tone Da Boss; @t1entertainment | Content Posting API (not built). Posts stay private until TikTok audits the app. |
| Threads | @tonedaboss | Threads API from Meta (not built). |
| X | @tonedaboss; @t1entertainment; @iowamusicawards; @iowasummerjam | X API (not built). Paid pay-per-use for new developers; owner must set up billing. |
| YouTube | @t1entertainment; @tonedaboss | YouTube Data API uploads (not built). Uploads stay private until Google audits the project. |

Brand "Big Bang" renamed to "Big Bang Foundation" (migration 3).


## Assistant connectors (2026-12-22)
One-time authorization per AI client; no recurring browser sign-ins or shared owner password. First stage: draft-only scoped bearer-key MCP connector (see docs/ASSISTANT_CONNECTORS.md); OAuth and client compatibility require follow-up verification. Preserve owner approval, private media restrictions, queue deduplication and publishing gates. Keep credentials out of chats and the public repository.

Owner-managed per-assistant keys are generated once in Accounts, stored as hashes, and independently rotatable/revocable. No new chats should need the dashboard password after secure connector setup in supported clients. Keys grant draft-only access, not publishing or owner administration.
