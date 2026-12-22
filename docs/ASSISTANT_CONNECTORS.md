# T1 Social assistant access (proposed)
## Goal
Authorize each assistant once, then use the same T1 Social queue from a new conversation. No assistant needs the owner password, browser cookie, Meta token, or database credential. The shared app remains the source of truth.

## Draft-only key connector
Proposed endpoint after review/deployment: https://social.t1entertainment.com/api/mcp
Stateless MCP over JSON HTTP, with separate owner-managed bearer keys. Tools: list_schedule (brand), create_schedule_drafts (brand, platforms, future Central date/time, caption, cleared HTTPS media and explicit family flag). Existing queue deduplication and owner review remain in force. No direct publish, approval, account-management, or secret access tools. Keys are not browser logins. List results are capped at 300 and hide captions marked as family content. A draft is not an approved or published post.

One-time owner setup after deployment:
1. Sign in once at https://social.t1entertainment.com/#accounts and open AI assistant connections. Choose Generate key for Claude (or another supported client). The app generates a random key and keeps only its hash in the database. The key is displayed once and can be copied directly to secure connector settings; never paste it into chat or GitHub.
2. In Claude custom connectors, add the endpoint and select API key with Authorization: Bearer where supported; paste the generated key into the secure connector settings, not chat. Enable the connector in conversations if needed.
3. Rotate or revoke a key from the same dashboard, without a redeploy. An issued key is not proof that the client connected. Last-used timestamp records successful key authentication.
4. Ask: "List the Iowa Music Awards schedule in T1 Social." Then use a future test draft, confirm it exists exactly once; approve actual posts only after review.

## Remaining work for seamless OAuth and other clients
- ChatGPT full custom MCP write support depends on plan and workspace access (currently documented for Business/Enterprise/Edu on web). Do not promise a personal Plus account can register this connector. Check available plugin access before onboarding.
- Muse's exact connector support/authentication must be verified. An OAuth-only client cannot use the proposed bearer key flow unless it supports API-key authentication.
- For OAuth-capable assistants, implement standard OAuth authorization code with PKCE, explicit one-time owner consent, strict redirect URI/client validation, refresh and revocation, resource/audience binding and narrowly scoped tokens. Prefer maintained OAuth/MCP libraries or a managed identity provider; do not share the existing admin cookie, reuse Meta credentials, make the dashboard public, or embed keys in prompts or URLs.
- Owner-facing key management and rotation are included; add auditable draft attribution and per-brand permissions as appropriate. Test actual Claude, ChatGPT, and Muse connections; verify production 401 with no key, revoke a test key, and verify drafts only. Preview deployments currently share the production DB according to prior handoff, so use a separate test DB before any write test.
- The owner can explicitly schedule approved content via the existing dashboard; agent-side approval is not implemented and must not bypass existing owner approval policy. If later requested, design a separately scoped owner-consent flow and test it before enabling any live publishing.
