# T1 Social Manager

Plans and schedules posts for T1 brands. For the Iowa Music Awards it builds one post per award category, tags the artists submitted in that category, and pairs each post with a song by a past IMA winner.

## How it works
- `index.html`: the planner page. "Build IMA category posts" makes the category posts; "Test publish" checks them without posting.
- `data/ima-public.json`: current categories and past winners, built from the IMA site's content.
- `data/ima-entrants.json`: submitted artists and their social handles. Not stored in git; rebuild it with `node scripts/build-ima-data.mjs <path to iowa-music-awards/content>` and either include it in the Vercel deployment or paste its contents into the `IMA_ENTRANTS_JSON` setting in Vercel (served by `api/entrants.js`).
- `api/publish.js`: checks a campaign. With live posting on, it schedules Facebook posts through Meta's Graph API.
- `api/cron.js`: daily run at about 6 PM Central that posts that day's Instagram items from `data/schedule.json` (Instagram's API can't schedule ahead).

## Turning on live posting
Nothing posts until all of these are set in Vercel: `LIVE_POSTING=on`, `META_PAGE_TOKEN`, `FB_PAGE_ID`, `IG_USER_ID`, `CRON_SECRET`.

Instagram's API can't add music from its own library, so the past winner's song has to be in the video itself.

## Tests
`npm test`
