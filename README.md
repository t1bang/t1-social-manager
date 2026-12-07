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

Instagram posts that are videos go out as Reels, and the app looks the past winner's song up in Instagram's music library and adds it when it's there. Photo posts can't carry library music through Meta's API.

## Connecting Meta

1. Make a Business app at developers.facebook.com with Facebook Login for Business, and add `https://t1-social-manager.vercel.app/api/meta/callback` as a valid redirect address.
2. Put the app's `META_APP_ID` and `META_APP_SECRET` in this project's Environment Variables in Vercel and redeploy.
3. Open the app and press **Connect Meta**. Sign in, and approve the IMA Facebook Page and its Instagram account.
4. Copy `FB_PAGE_ID`, `IG_USER_ID` and `META_PAGE_TOKEN` from the page you land on into Vercel. Nothing posts until `LIVE_POSTING` is `on`.

## Tests
`npm test`
