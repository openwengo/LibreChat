# LibreChat upstream review and rebase — 8 October 2026

The nine local commits were replayed onto upstream `origin/main` at `e1dfc1044` (6 October 2026). That target includes the `v0.8.8` release (#15735). The previous base was `f13b0eaef` (23 September 2026, `v0.8.8-rc4`), so 382 upstream commits were reviewed. The chronological list is in [the upstream commit inventory](docs/rebase-2026-10-08-upstream.txt). Commits on upstream `dev` that had not reached `main` are not included.

All nine local commits are kept. Two parts of one commit are dropped because upstream now ships them:

- **Dropped:** the client-side browser binding and the `setOAuthSession` change from "isolate MCP OAuth flows by deployment".
- **Not superseded:** upstream still has no MCP `elicitation/create` handler, no configurable AWS token store, no deployment namespace for MCP OAuth, no `invalid_scope` re-registration, no `GOOGLE_WORKSPACE_GROUP` enforcement, and no Google reverse proxy or size configuration for the Gemini image tool.

A final compatibility commit carries the adaptations below and this report.

The original tip, `1f3624a9654d4509085b4f3de7a1bdd95344cfe3`, is preserved as `backup/pre-upstream-rebase-2026-10-08`. No remote branch was pushed or rewritten. The untracked `MYBESTPRO-CA.crt` and `docker-compose.test-panel.yml` in the checkout were left in place.

## Decisions for each local commit

| Original commit                                           | Replayed as | Conflicts and resolution                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `d21ce53ee` — Google Workspace group restriction          | `7a191ac71` | Applied cleanly. Upstream rewrote social-login lookup for concurrent first logins (#16779). It kept the five-argument verify callback and `cb(null, user, info)`, so the access-token wrapper the group check depends on is unchanged.                                                                                                                                                                                                                                                                                                                                                    |
| `6126bfda2` — MCP elicitation                             | `5b72fb35e` | Upstream moved stream handling to typed `ChatEvent`s (#16335, #16336, #16378). Its `normalizeFrame` turns every frame with a `type` key into message content, so the elicitation frame now has its own branch and event (adaptation 2). MCP Apps (#13831) builds client capabilities per profile, and both now advertise `elicitation`. `useSSE` serves only the Assistants endpoints since #16336, so the fork's hunk there was dropped.                                                                                                                                                 |
| `437dd6936` — AWS/Mongo OAuth token storage               | `5b289aa80` | Additions on both sides only: the account-erasure imports beside upstream's email change (#14597), `@simplewebauthn/server` beside the AWS clients, and the `fileListLimit` and token-store schema tests. `package-lock.json` was regenerated from upstream's lockfile. That adds the two AWS clients and Cloud Identity, and moves `@aws-sdk/core` and Smithy forward by minor versions.                                                                                                                                                                                                 |
| `a703fa7e9` — isolate MCP OAuth flows by deployment       | `bcc45389d` | **Partly superseded.** Upstream #16634 makes the identical `setOAuthSession` change and requires browser binding at the callback. It also drops the pending-flow fallback, which the fork's callback still carried. `/reinitialize` already sets the binding cookies before the client opens the URL, and #16649 scopes them to the `DOMAIN_SERVER` path. The fork's binding in `useMCPServerManager`, its "Continue" wiring and its test were therefore removed, and upstream's callback is kept. The deployment namespace, flow-ownership checks and callback server-name check remain. |
| `1b88b8fbf` — recover stale MCP OAuth credentials         | `5c37416f3` | Applied cleanly. Upstream #16571 records credentials a resource server rejected, so status stops saying "connected". That complements the fork's `invalid_scope` re-registration; it does not replace it.                                                                                                                                                                                                                                                                                                                                                                                 |
| `223c245bd` — 10 September compatibility and report       | `a9767cfb3` | The conflicts followed from the rows above. The binding test file stays deleted.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `5fd6c7da2` — 24 September compatibility and report       | `b8b094f1c` | Same.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `4a2089f08` — Gemini image tool via Google reverse proxy  | `aacf6a749` | Applied cleanly; upstream did not touch these files.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `1f3624a96` — configurable Gemini aspect ratios and sizes | `cedd59906` | Applied cleanly.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

## Upstream changes relevant to this fork

- **Release:** `v0.8.8` final. `@librechat/agents` moves from `^3.9.3` to `^4.0.4`, a major version. The Helm chart only bumps its version.
- **MCP OAuth:**
  - Callbacks require browser binding (#16634).
  - Binding cookies follow the `DOMAIN_SERVER` path (#16649).
  - OAuth fetches refuse redirects and literal private IPs (#16514).
  - Rejected credentials are no longer reported as authorized (#16571).
  - Credential failures surface during tool loading (#16323).
  - The tool dialog can cancel a flow (#16561).
- **MCP:**
  - MCP Apps, off by default (#13831, #16297, #16300).
  - Per-user API keys bound to their destinations (#16536).
  - Per-agent tool approval modes (#16707).
- **Scheduled chats:** bound MCP consent and read-only enforcement (#16652, #16681, #16699). This applies only to a schedule that has a recorded consent, and consent can be recorded only when `interface.schedules.mcpConsent.enabled` is `true`. With that setting unset (the default), a schedule runs in the legacy mode: its MCP calls use the owner's stored credentials unattended, with every tool available. The checks are `enrolled === true` in `packages/api/src/schedules/authorization/execution.ts`, `mcp.ts`, `run.ts` and `MCPManager.callTool`.
- **Security:**
  - Startup rejects a malformed `CREDS_KEY` or `CREDS_IV` (#16402).
  - Admin OAuth codes can be redeemed only once (#16513).
  - Approval policy is enforced on headless runs (#16467).
  - Cached auth documents are evicted reliably (#16257, #16435).
  - `rateLimits` for import, speech and uploads now apply (#16432).
  - Dependency floors raised.
- **Other:** Claude Sonnet 5.5, GPT-6.1 Sol and GPT point-release resolution, Tailwind v4, composer redesign, passkeys, optional enforced 2FA for local and LDAP accounts, unread replies, and lighter tool-call previews.

## Compatibility adaptations

1. **The token store everywhere.** Upstream added four token paths that bypass the fork's configured store.
   - **MCP Apps** (`api/server/controllers/mcpApps.js`, #13831) passed the raw Mongo token methods, captured when the module loaded. App tool and resource calls would have missed every deployment-scoped or AWS credential, and written unscoped Mongo records. The controller now resolves `getTokenStoreMethods()` on each request.
   - **Tool approvals** (#16707) read the `Token` collection directly with unscoped `mcp:<server>` identifiers to pin the OAuth generation a review approved.
     - Under the fork that read always found nothing, while the live connection presents the real `credential_set_id`. Every reviewed OAuth MCP call would therefore have failed at dispatch with "The approved MCP OAuth authorization changed". That covers any tool approval, not only per-agent modes.
     - `createToolApprovalGrantMethods` now accepts a credential reader; without one it runs upstream's query.
     - The agent controllers use `getToolApprovalStorage()`, which reads through the token store (`createTokenStoreCredentialReader`).
   - **MCP server deletion** listed the users holding tokens with a direct `Token.distinct` on unscoped identifiers. That code predates this rebase (#15702), so the fork had been skipping those users' token cleanup. The token store now has `listTokenUserIds`, scoped like its other methods:
     - Mongo: `findTokenUserIds` in data-schemas.
     - Parameter Store: `GetParametersByPath` without decryption.
     - Secrets Manager: `ListSecrets` by name prefix.

     Both AWS listings read names only and use calls the store already needed, so no new IAM or KMS permission is required.

   - **`TokenMethods` type** gained a required `replaceTokenIfCurrent` for email changes (#14597). The fork's wrappers are now typed on the four methods MCP uses (`MCPTokenStore`); this was a `tsc` failure only.
   - **Not ported:** `MCPAuthorityProofResolver` (`mcpAuthority.ts`) also reads `Token` directly, but inside a Mongo transaction, and nothing in `api/` or `packages/api` calls it. It is listed under follow-up.

2. **Elicitation is routed per tool call.**
   - **Before:** elicitations were keyed by user, the connection kept one "current tool call", and the controller subscribed each stream to all of its user's elicitations.
   - **What that broke:**
     - On a shared app-level connection, a concurrent call by another user could receive the elicitation.
     - Two open chats of the same user both received it.
     - Resumed runs after a tool approval never subscribed, so their elicitations hung.
   - **Now:** the MCP tool call site passes `MCPManager.callTool` an `elicitation` handler for its own stream and tool call (`createToolCallElicitation`). The connection keeps one target per in-flight call. When a server request arrives:
     - It goes to the latest call only if every waiting call belongs to the same user.
     - Calls from different users are never guessed between: the request is cancelled and logged.
     - With no interactive call, it is cancelled immediately. That covers scheduled runs, MCP App proxy calls, non-streaming endpoints and calls without a tool card.
   - **Closing:** the pending elicitation lives in an `ElicitationRegistry` created by the API config, not in the `MCPManager` singleton. When the server cancels or the tool call ends, it is cancelled and an `elicitation_closed` frame removes the form.
   - **Approval-resume path:** covered without extra wiring, because resumed runs build their tools with the same `streamId`.
   - **Validation:** answers are checked with the SDK's `ElicitResultSchema` before they reach the server. The route only wires `createElicitationResponseHandler`, which validates the body and the owner.
   - **Client:**
     - The frame becomes a typed `elicitation` event before upstream's content branch, including frames buffered across a resume.
     - State moved from Recoil to a feature-owned Jotai atom.
     - Answers go through a React Query mutation and a new `mcpElicitationRespond` endpoint helper. The mutation lives in a component mounted only while an elicitation is open, so idle tool cards hold none.
     - Upstream now folds a running agent's activity into a collapsed card and opens it only for a call waiting on the reader (approval, sign-in, question). An open elicitation counts as one: its activity span renders unfolded, and its tool group opens, even over an earlier manual collapse, and keeps the form mounted.
     - The form is built on the shared `Input`, `Label`, `FieldMessage` and `fieldControl` primitives, with Tailwind v4 class names and described fields.
     - Decline and cancel failures are reported like submit failures.
     - Duplicate elicitation types in `packages/api` were removed.
3. **MCP Apps and elicitation share client capabilities.** Both profiles advertise `elicitation` (`{ form: {} }` after SDK normalization), and the Apps profile keeps its UI extension. Upstream's capability test now expects both.
4. **Fixups to replayed commits:** these were folded back into the commits that introduced them:
   - a duplicated scope import in `handler.ts`;
   - a blank line lost in the callback route;
   - 26 lockfile `resolved` URLs in the corporate registry's path form (the Google group and token-store commits). They are now in the canonical `https://registry.npmjs.org/<package>/-/<file>.tgz` form; a warm npm cache had hidden them.

## Validation

Builds and type checks used the `librechat` dev container: Alpine, Node `v24.16.0`, npm `11.13.0`, with this checkout mounted. `mongodb-memory-server` has no MongoDB build for Alpine, so the suites that need it ran on the host (Node `v24.17.0`) against the same `node_modules`, with `mongod` from `~/.cache/mongodb-binaries`. For those host runs, `sharp`'s glibc binaries (`@img/sharp-linux-x64` 0.35.4 and `@img/sharp-libvips-linux-x64` 1.3.3) were unpacked into `node_modules`; `package.json` and the lockfile are unchanged.

**Builds and type checks**

- `npm ci` completed against the regenerated lockfile.
- Through the corporate registry, `npm ci` with an empty npm cache only passes once the commit after this report raises `proxy-addr` and `handlebars` (see deployment follow-up).
- `npm run build` built all five workspaces, including the frontend bundle.
- `npx tsc --noEmit` passed in `packages/api`, `packages/data-schemas` and `client`. The `data-provider` build runs `tsc` and passed.

**Test suites**

| Workspace                                                                                                                                                            | Passed                                 | Failures                                                               |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | ---------------------------------------------------------------------- |
| `packages/api` unit suite (integration suites excluded, as in `test:ci`)                                                                                             | 19,712 tests in 714 suites, 21 skipped | `libreoffice.spec.ts` on the host only (see below)                     |
| `api` (whole suite)                                                                                                                                                  | 6,346 tests in 277 suites, 19 skipped  | 3 tests in `server/services/__tests__/ToolService.spec.js` (see below) |
| `packages/data-schemas`                                                                                                                                              | 3,927 tests in 101 suites              | none                                                                   |
| `packages/data-provider`                                                                                                                                             | 2,703 tests in 68 suites, 1 skipped    | none                                                                   |
| `client`: SSE and MCP hooks, message components (including activity folds, tool groups, `ToolCall` and the elicitation form), MCP components, stores, MCP data hooks | 2,756 tests in 159 suites              | none                                                                   |

- **`libreoffice.spec.ts`:** the host has LibreOffice on `$PATH`, which enables that spec's integration cases, while upstream disables in-process conversion. It passes (skipped) in the container, as do the `sharp` suites.
- **`ToolService.spec.js`:** the file is identical to upstream's and calls `mockResolveCodeExecutionContext`, which it never defines. #16793 and #16798 crossed upstream.

**New or changed coverage**

- Real MCP client and server elicitation routing: own stream, users never guessed between, latest call of one user, headless cancel, and cancel plus close when the call ends.
- The response handler.
- The `MCP.js` wiring: a streamed call gets a handler, a headless one does not.
- Frame normalization, the elicitation store and hook, the form (including the shared checkbox and accessible descriptions), and `ToolCall` rendering.
- Folds keeping an open elicitation visible: a live span renders unfolded with the form, a group opens inside a completed phase and reopens after a manual collapse. These fail on the code without the fix.
- Tool-approval epochs read from an injected store (MongoDB) and through a deployment-scoped token store.
- AWS owner listing by name only, with namespace isolation.
- MCP server deletion asking the store, and MCP Apps resolving the store per access.
- The capability profiles.

**Static checks**

- `node scripts/static-checks.mts --against origin/main --full` passed on the final head for ESLint, Prettier, import sorting, `package.json` validation, design-rule suppressions and unused i18n keys, over 103 files.
- Its circular-dependency and config-migration gates rebuild native and `dist` artifacts the host cannot use, so they ran by hand:
  - `config/circular-deps.mjs` in the container: no cycles in any workspace.
  - `config/jest.config.js` on the host: 32 tests in 6 suites.
- Its TypeScript gate is covered by the type checks above.
- The unused-package gate was not run (`depcheck` is not installed). `api/package.json` still declares the two AWS SDK clients only `packages/api` imports, a leftover of the original token-store commit.
- `git diff --check origin/main HEAD` passed.

**Not run**

- The Redis `*.cache_integration.*` suites and the other `*.integration.*` suites.
- Playwright end-to-end tests, including `mcp-apps` and `mcp-oauth-resume`.
- Live Google, AWS and MCP servers.
- CI and a remote review.

## Deployment follow-up

- **Corporate npm registry:** it refuses `proxy-addr` 2.0.7 (CVE-2026-90711) and `handlebars` 4.7.9 (GHSA-8r5x-fm3f-whwj, GHSA-p8wg-vrv2-v86f, GHSA-xw65-4hp5-5hc7), both locked by upstream. The commit after this report raises them; drop it once upstream does.
- **Before starting the new build:**
  - Check that `CREDS_KEY` is 64 hex characters and `CREDS_IV` is 32; the server now refuses to start otherwise.
  - Run `npm run smart-reinstall` (or rebuild the image) for `@librechat/agents` `4.x` and the new dependencies.
- **MongoDB:** no migration script. New indexes build at startup, including two on `conversations`, which can be slow on a large collection.
- **Defaults to hold until every replica runs this build:** `ALLOW_EMAIL_CHANGE` is on when unset (local accounts only), and `interface.runningChatRename` and `backgroundTasks.completionReceiptBatching` default to `true`. Set them off during a rolling upgrade. `TWO_FACTOR_BACKUP_CODE_FORMAT=strong` in `.env.example` should likewise wait.
- **Scheduled chats:** leave `interface.schedules.mcpConsent` unset to keep unattended MCP use as today.
- **MCP OAuth:**
  - An MCP OAuth server that redirects its metadata or token endpoints, or is reached through a literal private IP, now fails (#16514).
  - A callback opened in a browser without the binding cookies is rejected.
  - Keep `MCP_OAUTH_NAMESPACE`, `DOMAIN_SERVER` and the token-store configuration unchanged to retain existing token paths.
- **Elicitation with several API replicas:** pending elicitations remain process-local, as before. An answer that reaches another replica gets a 404, and the form stays open with an error so the user can retry. Use session affinity for `/api/mcp/elicitations` or a single API replica if MCP servers elicit.
- **Other:**
  - Admin OAuth code redemption needs Redis 6.2 or later.
  - On shutdown the server waits up to 5 s for background results, so the Kubernetes termination grace period must exceed it.
- **Follow-up:** route `MCPAuthorityProofResolver`'s token read through the token store if upstream starts calling it.

The original branch remains available as `backup/pre-upstream-rebase-2026-10-08`, and `openwengo/main` was left untouched. Publishing the rebased fork will require a deliberate history update against that remote.
