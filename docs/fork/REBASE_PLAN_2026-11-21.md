# LibreChat upstream rebase plan — 21 November 2026

This is a plan; nothing has been rewritten yet. Local `main` (`c5c7dfc41`) and `openwengo/main` are untouched. Conflicts were measured by a trial replay in a throwaway worktree under `/tmp`, removed afterwards.

**Situation.** Local `main` carries 16 commits on merge base `e1dfc1044`, the upstream `main` of 6 October 2026 used by the last rebase. Upstream `origin/main` (fetched 21 November, head `4700c44eb` of 19 November) is 921 commits ahead. It contains `v0.8.9-rc1` (22 October), `v0.8.9` (`d4e85d220`, 17 November) and 125 commits after that tag. The upstream diff covers 5,480 files (+678k / −117k lines). The chronological list is in [the upstream commit inventory](rebase-2026-11-21-upstream.txt).

## 1. Summary

- **Superseded, to drop (2 commits):**
  - `c5c7dfc41` (DOMPurify / ip-address): a cherry-pick of upstream #17379, which upstream now contains as `94ae8a419`.
  - `ecdcb753b` (proxy-addr / handlebars floors): upstream's lockfile now resolves `proxy-addr` 2.0.8 and `handlebars` 4.7.10, the versions the corporate registry accepts.
- **Still needed (11 feature commits):** upstream implements none of them.
  - One is partly overlapped: stale MCP OAuth credentials. Upstream now forces a new grant on a refresh `invalid_scope`, but keeps the stale client registration that the fork discards.
  - One must be rebuilt: the `@librechat/agents` patch. The SDK moves from 4.0.4 to 4.2.12 and still has the bug.
- **Compatibility commits (3):** the 10 September, 24 September and 8 October "adapt retained integrations" commits each mix adaptations of up to four features with a rebase report. Recommendation: fold each adaptation into the feature it adapts (decision D2).
- **Textual conflicts are moderate:**
  - Replaying the whole fork in one step conflicts in 39 files, about 65 hunks.
  - Replayed one by one, 5 of the 16 commits apply cleanly.
- **The real work is semantic:** code that applies cleanly but no longer fits.
  1. **Elicitation client:** it must be ported into the new `@librechat/chat` workspace. Upstream moved stream handling and tool cards there, and deleted `useResumableSSE.ts`.
  2. **Token-store bypasses (security / data retention):** upstream added code that skips the fork's token store.
     - Account erasure never deletes a deleted account's tokens from AWS.
     - It also no longer revokes other users' credentials for the deleted account's MCP servers.
     - A Responses API path makes reviewed OAuth MCP calls fail.
  3. **Namespace escape (security):** a new OAuth flow-access check (`access.ts`, #17408) ignores the deployment namespace.
  4. **Smaller adaptations:** Zod v4, the admin-config rules (deployment-only paths, credential rebinding), and the rebuilt agents SDK patch.
- **Effort, rough:** about one working week.
  - Elicitation: 2 days.
  - Token store and namespace: 1 day.
  - Other features: 1 day.
  - Dependencies and patch: half a day.
  - Validation and report: 1 to 1.5 days.
- **Before starting:** nine decisions in §6. Each has a recommendation.

## 2. Local commits: superseded or not

The "trial replay" column comes from replaying the commits one by one onto `origin/main` (§4).

| Commit                                                  | Verdict                  | Why                                                                                                                                                                                                                                     | Trial replay       | Work beyond resolving conflict markers                                                                                                                                                                                                                                                     |
| ------------------------------------------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `7a191ac71` Google Workspace group restriction          | Keep                     | No group enforcement upstream. `googleStrategy.js` and the five-argument `socialLogin` callback (`cb(null, user, info)`) are unchanged.                                                                                                 | Clean              | In `oauth.js`, keep upstream's `requirePreAuthTenantContext` / `requireCallbackTenant` and insert the group check after passport.                                                                                                                                                          |
| `5b72fb35e` MCP elicitation                             | Keep                     | `git grep -i elicit origin/main` finds nothing.                                                                                                                                                                                         | 6 files, 7 hunks   | Port onto `@librechat/chat` (§5.1).                                                                                                                                                                                                                                                        |
| `5b289aa80` MCP OAuth tokens in AWS or MongoDB          | Keep                     | No configurable token store upstream.                                                                                                                                                                                                   | 9 files, 11 hunks  | Route upstream's new token paths through the store (§5.2). Make `auth.tokenStore` a deployment-only path (§5.5).                                                                                                                                                                           |
| `bcc45389d` isolate MCP OAuth flows by deployment       | Keep                     | No namespace upstream; `REDIS_KEY_PREFIX` isolates Redis keys only, not token identifiers or flow ownership.                                                                                                                            | 1 file             | Port the namespace check into upstream's new `access.ts`. Do not restore access to `system` flows (§5.3).                                                                                                                                                                                  |
| `5c37416f3` recover stale MCP OAuth credentials         | Keep (partly overlapped) | On refresh, upstream answers `invalid_scope` with `null`, forcing a new grant (`tokens.ts:1761`). It keeps the stored client registration, and `isClientRejectionMessage` still lacks `invalid_scope`.                                  | Clean              | Drop the unused `getOAuthCredentialFailure` / `OAuthCredentialFailure` (only tests use them).                                                                                                                                                                                              |
| `a9767cfb3` 10 Sep compatibility + report               | Fold into features       | Elicitation and OAuth adaptations, plus the 10 Sep report.                                                                                                                                                                              | 1 file             | See the path mapping in §7.                                                                                                                                                                                                                                                                |
| `b8b094f1c` 24 Sep compatibility + report               | Fold into features       | Google group, elicitation and OAuth adaptations, plus the 24 Sep report.                                                                                                                                                                | 1 file             | Same.                                                                                                                                                                                                                                                                                      |
| `aacf6a749` Gemini image tool via Google reverse proxy  | Keep                     | Upstream has no `genai.ts`; `GeminiImageGen.js` still builds its client from the API key only.                                                                                                                                          | Clean              | `@google/genai` was removed from `packages/api/package.json` (#17118), but `genai.ts` imports its `HttpOptions` type: re-add the dependency or use a local type. `resolveModelHeaders` now takes the agent: pass `createSafeAgent(...)`. Keep upstream's reworked error handling (#17934). |
| `cedd59906` configurable Gemini aspect ratios and sizes | Keep                     | `toolkits/gemini.ts` unchanged upstream; the deferred system tools (#17864) reuse the same schema.                                                                                                                                      | Clean              | None.                                                                                                                                                                                                                                                                                      |
| `5eeef0f84` 8 Oct compatibility + report                | Fold into features       | The elicitation redesign, the token store everywhere, the 8 Oct report.                                                                                                                                                                 | 13 files, 28 hunks | See §7.                                                                                                                                                                                                                                                                                    |
| `ecdcb753b` proxy-addr / handlebars floors              | **Drop**                 | Upstream's lockfile has `proxy-addr` 2.0.8 and `handlebars` 4.7.10.                                                                                                                                                                     | 1 file             | —                                                                                                                                                                                                                                                                                          |
| `a555665ca` endpoint-level compaction configuration     | Keep                     | Upstream still has only the top-level `summarization` block and no `summarization.ts`. `createRun` still prefers the per-agent block (`run.ts:2664`), and every agent still goes through `initializeAgent`, SDK-backed agents included. | 12 files, 22 hunks | Zod v4 (§5.4). Credential rebinding (§5.5). Re-insert into the reshaped `initialize.ts` (returned object), `endpoints.ts` (after the new Vertex block) and `responses.js`. In `parts.tsx`, use the renamed agent maps (`savedAgents`).                                                     |
| `44607bcd8` format MCP results for the agent's provider | Keep                     | #18000 makes unknown-provider MCP images display-only on purpose. `buildAgentToolContext` still passes the stored agent, and upstream now copies the agent in more places. `vertexai` is still missing from `RECOGNIZED_PROVIDERS`.     | Clean              | None expected; `tsc` will confirm `withRunProvider` against upstream's `Agent` type.                                                                                                                                                                                                       |
| `89577d8bb` custom endpoint default context window      | Keep                     | `resolveAgentInferenceParameters` (#17220) projects saved values only and never applies `paramDefinitions` defaults.                                                                                                                    | 2 files, 5 hunks   | Server: insert the fallback after `extractLibreChatParams` (`initialize.ts:1601`) and keep upstream's `Math.min(…, sharedInputLimit)`. Client: re-implement the mirror inside the rewritten `useTokenLimits` (`selection` memo). Its spec needs new mocks.                                 |
| `ebeeb9f8f` patch `@librechat/agents`                   | Keep, rebuild            | In the 4.2.12 source, `compactToolContent` still measures every block, then each atomic block, against one shared 1M character-work budget (`jsonStringLength` unchanged). The 4.2.7 build is unpatched as well.                        | 2 files            | Regenerate as `patches/@librechat+agents+4.2.12.patch` (§5.6).                                                                                                                                                                                                                             |
| `c5c7dfc41` DOMPurify / ip-address                      | **Drop**                 | Identical to upstream `94ae8a419` (#17379).                                                                                                                                                                                             | 1 file             | —                                                                                                                                                                                                                                                                                          |

## 3. What the 921 upstream commits bring

By type: 333 fix, 213 refactor, 191 feat, 54 test, 34 perf, 29 chore, 25 ci, 7 style, 2 docs. 445 commits landed in October and 476 in November.

|                             | Fork base (`e1dfc1044`)                                             | Upstream (`4700c44eb`)                               |
| --------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------- |
| Release / config version    | v0.8.8 / 1.3.17                                                     | v0.8.9 / 1.3.19                                      |
| Node (`.nvmrc`, Dockerfile) | 24.16.0                                                             | 24.22.3                                              |
| `@librechat/agents`         | 4.0.4                                                               | 4.2.12                                               |
| `@modelcontextprotocol/sdk` | 1.30.0                                                              | 1.32.1 (credential leak GHSA-6qxp-vccf-f47h, #17015) |
| `zod`                       | 3.25                                                                | 4.6.7 (#17442)                                       |
| Helm chart                  | 2.0.17                                                              | 3.2.1 (bundled database auth on by default, #17047)  |
| Workspaces                  | `api`, `client`, `packages/{api,client,data-provider,data-schemas}` | adds `packages/chat` and `packages/channel-gateway`  |

The main themes:

1. **The chat UI moves into `@librechat/chat`.** About 90 refactors (#16964 → #18203) move the stream core, resumable SSE, steering, the composer, tool parts and the stream event handlers into the package.
   - App-specific pieces are injected through grouped host services and render slots.
   - `client` becomes a host of that package.
   - This is the largest structural change for the fork.
2. **New ways to run agents:**
   - remote SDK runtimes (#18114, #18150, #18189, #18250, #18261, #18410, #18419);
   - persisted, resumable background Responses (#17594–#17613);
   - a Slack channel gateway, run as a separate service with Docker and Helm options (#17607–#17982);
   - side chats beside the conversation (#18417, #18440, #18469–#18547);
   - a session rail for subagents and background tasks (#18504);
   - system tools deferred behind tool search (#17864).
3. **Authorization:**
   - Schedules can be authorized per tool, per server or for the whole agent, with deadlines (#18260–#18561). All of it applies only when `interface.schedules.mcpConsent` is enabled.
   - Agent API keys are limited to the MCP tools their owner granted (#18280). The `delegated` mode stays opt-in; `owner` remains the default (#18448).
   - MCP grants are bound to the authorized agent state and server identity (#18233).
   - Tool approvals: keyboard controls, env-reference servers, pattern matching and authoritative reads.
4. **MCP:**
   - OAuth sign-in is deferred until a deferred tool is used (#17225).
   - System OAuth flows are denied over HTTP (#17408).
   - Sign-in prompts are recovered across replicas and reloads (#17455, #17604), and connect results survive across replicas (#17571).
   - OAuth diagnostics are redacted (#17409, #17603).
   - MCP name reservations are scoped by tenant (#18238; migration in `UPGRADING.md`).
   - Header templates can include the agent identity (#18113); catalog lookups run concurrently (#17973); connection observation metadata is exposed (#18473).
5. **Admin config v2:**
   - a portable store with revisions (#17326) and an atomic changes endpoint (#17328);
   - secrets v2 for MCP and Azure credentials (#17353) and read APIs (#17383);
   - config profiles that hide or rename endpoints and MCP servers (#17327, #17396, #17399);
   - deployment-only paths and base-first precedence (#17352);
   - audit logging of admin, sharing and credential actions, with an optional fail-closed mode (#17052–#17054).
6. **Security hardening:**
   - random-IV v3 encryption for plugin credentials and provider keys; `decryptV2` rejects plaintext; strong backup codes by default (#16996, #17051);
   - redaction of emails, IPs and OAuth, action, config and attachment credentials in logs;
   - IPv4-translated IPv6 targets blocked (#18002);
   - stop restricted to the generation's owner (#17256);
   - OAuth GET routes gated behind terms acceptance (#17935);
   - Node, undici and DOMPurify security releases.
7. **Integrations:**
   - pull-request lookups for GitHub, GitHub Enterprise, GitLab and Bitbucket, shared through Redis, with user-connected accounts;
   - Langfuse prompts: sync, preview, use as agent instructions;
   - skills lifecycle and management API;
   - PostgreSQL for tool favorites (#18032);
   - OpenTelemetry tool execution logs (#18035);
   - masked session replay (#17194);
   - machine enrollment through browser approval (#17344).
8. **Models:**
   - Claude Haiku 5.5, Fable 5.2 and Mythos 5.2; Gemini 4 Argon and Gemini Hydrogen; GPT-6.1 Terra, GPT-6 Cyber and GPT-6.2 Sol; GPT Image 2.6;
   - Bedrock context windows; native Google token rates;
   - reasoning effort and Gemini thinking levels on custom endpoints (#16797, #17951);
   - balance resets on calendar boundaries (#18144).
9. **Performance and UI:**
   - lazy-loaded libraries and popovers, progressively mounted threads;
   - cached JWT users and batched auth-path reads (#17466); indexes for hot lookups (#17259, #17464); Lighthouse budgets in CI;
   - theme registry primitives, welcome-screen options, model maker marks, right-to-left support, inline ask-user questions.

**Where this touches the fork:**

| Upstream change                                                        | Effect on the fork                                                                                                                                                          |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@librechat/chat` (theme 1)                                            | The elicitation client must move to package hooks and slots (§5.1).                                                                                                         |
| Remote SDK runs, background Responses, side chats, subagents (theme 2) | New MCP tool-call paths. Most go through the same tool loaders, so the token store and provider formatting apply. Side chats drop elicitation events unless covered (§5.1). |
| Account erasure rewritten into `packages/api`                          | Bypasses the token store (§5.2).                                                                                                                                            |
| `access.ts` (#17408)                                                   | Ignores the deployment namespace (§5.3).                                                                                                                                    |
| Admin config v2 (theme 5)                                              | `auth.tokenStore` and per-endpoint `summarization.parameters` need classifying (§5.5).                                                                                      |
| Zod v4, agents SDK 4.2.12                                              | Schema fixes (§5.4) and a rebuilt patch (§5.6).                                                                                                                             |
| Deferred sign-in, prompt restore, reconnect cleanup                    | Already covered: they take injected token methods, which the fork's store supplies.                                                                                         |

## 4. Trial replay

The trial ran in a throwaway worktree at `origin/main`. Each local commit was cherry-picked in order. When a commit conflicted, it was committed with its conflict markers so the replay could continue. Later counts are therefore approximate: markers carry forward, and single-file conflicts were counted without a hunk number.

| Result   | Commits                                                                                                                                                                                                                                                                                                                    |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Clean    | Google group, stale credentials, Gemini proxy, Gemini sizes, MCP provider formatting                                                                                                                                                                                                                                       |
| Conflict | Elicitation (6 files, 7 hunks); token store (9 files, 11 hunks); 8 Oct compatibility (13 files, 28 hunks, mostly elicitation UI); compaction (12 files, 22 hunks); context window (2 files, 5 hunks); agents patch (Dockerfile, lockfile); namespace, 10 Sep and 24 Sep compatibility, proxy-addr, DOMPurify (1 file each) |

Replaying the whole fork as a single squashed commit conflicts in 39 files, about 65 hunks. The densest:

- `initialize.test.ts`: 8 hunks.
- `packages/chat/.../ToolCall.tsx`: 4 hunks.
- `data-schemas/src/methods/index.ts`: 4 hunks.
- `useTokenLimits.ts`: 3 hunks.

Git followed upstream's renames: the fork's `ToolCall.tsx` and `frames.ts` hunks landed in `packages/chat`. `useResumableSSE.ts` is a modify/delete conflict. The Dockerfile and root `package.json` conflicts are trivial: the `patches` copy goes beside upstream's new `vendor/code` and `packages/chat` copies, and the `proxy-addr` floor is no longer needed.

## 5. Foreseen difficulties

### 5.1 Elicitation onto `@librechat/chat`

**Server side:** mostly re-anchoring, about half a day.

| Piece                                                                            | In `origin/main`                                                                                                                                                                                                                              |
| -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mcp/elicitation.ts`, `zod.ts` schemas, route, registry, `ServerSentEvent` types | Same paths; replay mechanically.                                                                                                                                                                                                              |
| `callTool({ elicitation })`                                                      | `MCPManager.callTool`: add the field beside `mcpApps`, register after `setRequestHeaders`, release in the `finally` block. `createAgentMCPTool` types its invocation as `Parameters<MCPManager['callTool']>[0]`, so the field passes through. |
| Request handler                                                                  | Upstream split the connection's listeners (`subscribeToResources`, `subscribeToToolListChanges`). Give elicitation its own `subscribeToElicitations()`. The per-profile capabilities (`connection.ts`) gain `elicitation: {}`.                |
| Call site                                                                        | `MCP.js` `createToolInstance` now receives `streamId`, `jobCreatedAt` and `unattended`. Pass `createToolCallElicitation(...)` in the `invokeTool` call next to `mcpApps`, and treat `unattended === true` as headless.                        |
| SDK 1.32.1                                                                       | Its elicitation request wrapper is identical to 1.30, and the fork's method schema still typechecks under Zod 4.                                                                                                                              |

**Tool-call paths and the "no interactive call → cancel" default:**

- **Cancelled immediately:** the Chat Completions API and foreground Responses (both run with no stream), and the MCP Apps proxy.
- **Sends the form to the owner's generation stream:** background Responses. This is the same policy upstream uses for its OAuth prompts.
- **Keep the stream and call id:** remote SDK host tools, subagents and approval resumes.
- **Gap that exists in the fork today:** a legacy schedule (`mcpConsent` unset) has no authorization execution but still sets a stream id. Its elicitations therefore wait until the server or the tool times out. Fix by passing an explicit schedule flag (D3).

**Client side:** about 1 to 1.5 days.

| Fork location                                              | Target                                                                                                                                                                                                                                                                                                                      |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `frames.ts` normalization                                  | `packages/chat/src/core/transport/frames.ts`: add the two branches before the `type` check. Mechanical.                                                                                                                                                                                                                     |
| Live dispatch (was in `useResumableSSE`)                   | `handleFrame` in `packages/chat/src/core/resumable/frames.ts`, beside the `pending_action` branch.                                                                                                                                                                                                                          |
| Frames buffered across a resume (was in `useResumableSSE`) | `handleSync` in `core/resumable/sync.ts`. A frame with `type` and no `event` goes to `contentHandler`, so the elicitation check must come first. Otherwise the form frame becomes a content part, which is the bug the fork already fixed once.                                                                             |
| Reaching the client store                                  | Add an optional host service group `elicitations?: { open, close }` to `ResumableHost` (`core/resumable/host.ts`). The client supplies it in `useResumableServices` (`client/src/hooks/SSE/resumable.ts`), writing the existing Jotai atom. Every pane goes through that hook.                                              |
| Form on the tool card (was in `ToolCall.tsx`)              | The existing slot `PartRenderers.wrapTool` (`packages/chat/src/components/Part.tsx`). The client already uses it to append `<ToolApproval>` (`client/.../Content/Part.tsx`). Append a component that mounts `<Elicitation>` while the atom holds an entry for the tool call. The package's `ToolCall.tsx` stays upstream's. |
| Form, hook, atom, mutation, data-provider helpers          | Stay in `client`, mechanical. The `@librechat/client` primitives they use are still exported.                                                                                                                                                                                                                               |
| Activity folds (`ContentParts.tsx`, `ToolCallGroup.tsx`)   | Still in `client`; the hunks replay with offsets. `hasPendingApprovalInPart` now comes from `@librechat/chat`.                                                                                                                                                                                                              |
| Side chats                                                 | They use a separate event applier (`core/apply.ts`, `react/follow.ts`) that would drop elicitation events. Covering them is small: add the two types and an optional `elicitations` member (D3).                                                                                                                            |

Moving the form itself into `packages/chat` is not recommended now. It would need host-supplied I/O and localization, and compliance with the package's boundary lint (no `~/` imports, no module-load use of mocked packages). Tests move with the code:

- `frames.spec.ts` moves into the package.
- New live and resume cases go in `dispatch.spec.ts` (plus `apply.spec.ts` if side chats are covered).
- The `ToolCall` elicitation case moves to `Part.test.tsx`.
- `elicitation.test.ts` needs the new subscribe method.

### 5.2 Token store: new paths that skip it

Upstream has added token paths that would not go through the fork's store:

1. **Account erasure (security and data retention).** Upstream moved erasure into `packages/api/src/user/erasure.ts`.
   - It deletes tokens with the raw `deleteTokens({ userId })`.
   - It finds the other users of the deleted account's MCP servers with `findMCPServerOAuthTokenUserIds`, a direct `Token.distinct` on unscoped `mcp:<server>` identifiers (`data-schemas/src/methods/mcpServer.ts`).

   Three entry points feed it raw Mongo methods: `UserController.js`, the admin users route (`createErasureResolver`), and the `config/delete-user.js` CLI.
   - With the AWS backend, a deleted account's tokens are never removed.
   - With any backend, the lookup finds nobody, so other users' credentials for the removed servers are not revoked.
   - The fork's previous fix sat in a `UserController.js` function upstream rewrote, so it is lost in the conflict.

   **Fix:** give `UserErasureDeps` an optional token store and wire all three entry points. The CLI must call `initializeTokenStore` first.

2. **Responses API tool approvals.** `responses.js:458` passes `toolApprovalStorage: db` (new with #17605). Reviewed OAuth MCP calls there fail with "approved MCP OAuth authorization changed". **Fix:** use `getToolApprovalStorage()`, as the chat controller does.
3. **`MCPAuthorityProofResolver`** is still called only from its spec; it stays on the follow-up list.

**Conflict sites to re-resolve** (the fork's earlier patches, inside code upstream changed):

- `controllers/mcp.js`: `Token.distinct` is back next to upstream's new viewer logic.
- `routes/mcp.js`, `services/MCP.js` (now inside `invokeTool`), `Tools/mcp.js`, `MCP/oauthCleanup.js`, `initializeOAuthReconnectManager.js`, `mcpApps.js`, `agents/client.js`.

**Replay cleanly:** `Schedules/mcp.js`, `toolApprovalGrant.ts` and the token methods. The `TokenMethods` and `MCPTokenStorage` interfaces did not change shape, so the AWS stores need no new methods.

**A silent failure to guard against:** `configSchema` strips unknown keys. If `auth: authConfigSchema.optional()` is lost while resolving the heavily reworked `config.ts`, the token store silently falls back to Mongo, and new tokens are written outside the configured store. A test should pin it. There is no key collision: upstream's own `auth` is nested under `remoteApi`.

### 5.3 Deployment namespace

**Inherited:** every new flow-ID site (pending prompts, cleanup, connect, the routes) goes through `MCPOAuthHandler.generateFlowId` / `parseFlowId`, which upstream left unchanged.

**The one escape:** #17408 moved the HTTP flow-access check into `packages/api/src/mcp/oauth/access.ts`, which compares only `userId`.

- It would accept another deployment's flow for the same user, so port the fork's ownership check into it.
- When resolving `routes/mcp.js`, do not keep the fork's `|| isFlowOwnedByUser(flowId, 'system')`. Upstream now denies system flows over HTTP on purpose.
- Keep the fork's callback check (`parsedFlowId.serverName !== serverName`), which upstream still lacks.

**Gaps that predate this rebase:**

- Tenant flow IDs are built without the namespace.
- `getMCPOAuthLeaseId` has no namespace, and #17604 added a caller.
- Before `initializeTokenStore` runs, and in CLIs, `TokenStore.js` hands out raw unscoped Mongo methods.

### 5.4 Zod v4

| Location                          | Issue                                                                                                                                                                                                                                                                                                                                                         |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `config.ts` (compaction)          | The fork's `summarization` schema uses the single-argument `z.record(...)`, which Zod 4 rejects. Keep upstream's two-argument form. The fork's move of the summarization schemas above `baseEndpointSchema` is still required.                                                                                                                                |
| `data-provider/src/tokenStore.ts` | `.default()` inside `.partial()` now produces values: `aws: {}` gets both prefixes, `retry: {}` gets `{ maxAttempts: 3, backoffMs: 200 }`. Checked against Zod 4.6.7. Behaviour is unchanged because the runtime fallbacks are identical, so stored token paths do not move. Tidy-up: keep either the defaults or `.partial()`, and pin the result in a test. |
| Error messages                    | Zod 4 wording differs. The fork's specs check `success` only.                                                                                                                                                                                                                                                                                                 |
| `mcp/zod.ts` (elicitation)        | Compiles as is. It rejects titled and multi-select enums that SDK 1.32 accepts. Switching to the SDK's `ElicitRequestSchema` is optional (D8).                                                                                                                                                                                                                |

### 5.5 Admin config v2

- **`auth.tokenStore` is read once at startup and decides where credentials live.** Add it to `DEPLOYMENT_ONLY_CONFIG_PATHS` (`'startup'`). Otherwise an admin or profile override would be accepted, would change nothing, and would show up in the "effective config" read API as if it applied.
- **Per-endpoint `summarization.parameters` need rebinding protection.** Upstream protects only the top-level `summarization.parameters` against credential rebinding (`DESTINATION_BINDINGS` in `packages/api/src/app/rebinding.ts`).
  - An override layer could set `endpoints.<x>.summarization.parameters.baseURL` and send the endpoint's key to another host.
  - Add bindings for the named endpoints and for custom endpoints by name, or declare these paths base-only.
  - This matters only if admin config profiles are used, but the fix is small.
- **Minor:** `ENV_LITERAL_TEXT_PATHS` lists only the top-level summarization prompts. Admin writes of per-endpoint prompts containing `${...}` are rejected, which is strict but safe.

### 5.6 The `@librechat/agents` patch

- Rebuild it against 4.2.12 with `patch-package`. The dist files are still `dist/{cjs,esm}/utils/toolContent.*`.
- `artifacts.test.ts` must pass with the patch and fail without it, which confirms the bug is still present.
- Rename the file to `@librechat+agents+4.2.12.patch`. `postinstall` and the Dockerfile `COPY patches` lines stay.
- The lasting fix belongs upstream in `danny-avila/agents` (D5).

### 5.7 Dependencies and lockfile

- **Regenerate, don't merge:** start from upstream's `package-lock.json` and add the fork's dependencies with `npm install --package-lock-only`:
  - `@aws-sdk/client-ssm`, `@aws-sdk/client-secrets-manager`;
  - `@googleapis/cloudidentity`;
  - `patch-package` (root `dependencies`, because the runtime image installs with `--omit=dev`);
  - `@google/genai` in `packages/api` if kept.
- **Corporate registry:** all 368 tarballs that are new in upstream's lockfile answer HTTP 200 through Nexus, so nothing is blocked today. Probe again after regeneration.
- **Canonical URLs:** regeneration writes new entries as `https://registry.npmjs.org/repository/npm-registry-proxy/...`. Rewrite them to the canonical form and verify with `npm ci` against an empty cache, as in October.
- **Release age:** the managed npm setting `min-release-age=3` refuses versions under three days old.
  - `@librechat/agents` 4.2.12 was published 2026-11-19 15:53 UTC, so it becomes eligible on **2026-11-22 around 16:00 UTC**.
  - The same bump brought langfuse 6.1.1 and OpenTelemetry 0.223.x.
  - Regenerate the lockfile after that date rather than overriding the policy (D7).
- **`bun.lock`:** upstream maintains it, but it has never contained the fork's dependencies. Leave it as upstream ships it, as previous rebases did.

### 5.8 Toolchain and working environment

- **Node:** upstream builds with Node 24.22.3.
- **The dev container:** `librechat` runs Node 24.16.0 from the `librechat-dev` image and bind-mounts this checkout at `/app`. It is also the local instance used for wengoagent tests. Rebasing in this checkout would reinstall its `node_modules` mid-work.
- **Recommendation (D6):** rebase in a separate worktree and build it in a separate container on `node:24.22.3-alpine`, keeping the running instance intact until the switch.
- **Typechecks:**
  - Each workspace now runs `scripts/typecheck.mts`, and `packages/chat` also typechecks its tests (`-p test/tsconfig.json`).
  - Run `npx tsc --noEmit` (or the workspace `typecheck`) in `packages/api`, `packages/chat`, `packages/data-provider`, `packages/data-schemas` and `client`.
- **Host-run tests:** the known constraints still apply.
  - Mongo-backed suites run on the host.
  - `sharp`'s glibc binaries must be present.
  - Set `LIBRECHAT_LOG_DIR` for host `api` runs.
  - Raise the heap for `tsc`.

### 5.9 Gaps found that predate this rebase

These are not regressions, but they were found during the audit. D4 decides which ones to fix now.

- **Legacy schedules wait on elicitations** instead of cancelling them (§5.1).
- **Namespace:** tenant flow IDs and the OAuth lease ID are not namespaced; the default token methods are unscoped before `initializeTokenStore` (§5.3).
- **Token-holder listing:** `listTokenUserIds` does not filter by tenant, unlike upstream's Mongo listing.
- **Google group:** the admin panel's Google login (`routes/admin/auth.js`) skips the check, and `group_access_denied` is not one of the toasted login errors, so a rejected user sees no message.

## 6. Decisions to take before starting

| #   | Decision                | Options                                                                                                                                       | Recommendation                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Target                  | `origin/main` at `4700c44eb`, or the `v0.8.9` tag (`d4e85d220`, 125 commits fewer)                                                            | **`4700c44eb`, frozen for the whole rebase.** It matches previous practice (upstream head, which contains the release) and adds post-release fixes: credentials kept out of logs (#18517, #18445), interactive action sign-in refused on remote API runs (#18256), connect results across replicas (#17571). The 125 extra commits touch 45 of the fork's files, but the trial already measured them. Do not chase newer upstream commits mid-rebase. |
| D2  | History shape           | (a) keep "original commits + one compatibility commit per rebase"; (b) one commit per feature, with the three compatibility commits folded in | **(b).** The 10 Sep, 24 Sep and 8 Oct commits each mix up to four features, so every rebase replays obsolete intermediate states. The elicitation Recoil store is created, then converted to Jotai; the binding test is added, then deleted. Folding gives 11 self-contained feature commits plus one documentation commit (§7). Optionally move the four reports and inventories under `docs/fork/`.                                                 |
| D3  | Elicitation integration | Atom in `client` with an optional host group and `wrapTool`, or move form and state into `packages/chat`                                      | **Keep it in `client`** (§5.1). Also cover side chats (small; otherwise their forms stay invisible until timeout). Make `unattended` and an explicit schedule flag headless.                                                                                                                                                                                                                                                                          |
| D4  | Fixes beyond the replay | Erasure, `access.ts`, `responses.js` and the §5.9 gaps                                                                                        | **Required:** erasure wiring, the `access.ts` namespace check, `responses.js`, keeping `auth` in `configSchema`, the deployment-only path, rebinding. **Should:** namespaced tenant flow and lease IDs, scoped default token methods, tenant filter on listing, legacy-schedule headless flag. **Follow-up:** admin Google login, login toast, `MCPAuthorityProofResolver`.                                                                           |
| D5  | Agents SDK fix upstream | Keep only the local patch, or also open an issue or PR on `danny-avila/agents`                                                                | Keep the patch, and decide separately whether to publish the fix upstream. That is an outward-facing action, to be done only on your go-ahead.                                                                                                                                                                                                                                                                                                        |
| D6  | Where to work           | This checkout (container-mounted, local instance), or a separate worktree and container                                                       | **Separate worktree** `../LibreChat-rebase-1121` on branch `rebase/upstream-2026-11-21`, built in a Node 24.22.3 container. Switch `main` only at the end.                                                                                                                                                                                                                                                                                            |
| D7  | Lockfile timing         | Regenerate now with the policy overridden, or after 2026-11-22 16:00 UTC                                                                      | **After the date.** The code work comes first anyway, so this costs nothing.                                                                                                                                                                                                                                                                                                                                                                          |
| D8  | Elicitation schema      | Keep the fork's schema, or switch to the SDK's `ElicitRequestSchema` with titled and multi-select enums                                       | **Keep for this rebase**; the switch is a feature change to do separately.                                                                                                                                                                                                                                                                                                                                                                            |
| D9  | Publishing              | Force-update `openwengo/main`, or push a new branch                                                                                           | Decide after validation. `openwengo/main` currently equals local `main` (`c5c7dfc41`), so publishing the rebase in place rewrites a shared branch. Anyone building from it must reset, and `backup/pre-upstream-rebase-2026-11-21` should be pushed too.                                                                                                                                                                                              |

## 7. Execution plan

**Phase 0: preparation**

1. Tag the current tip: `backup/pre-upstream-rebase-2026-11-21` at `c5c7dfc41`.
2. Create the worktree from the frozen target (D1, D6) and a build container for it. Keep the untracked `MYBESTPRO-CA.crt` and `docker-compose.test-panel.yml` where they are.
3. Copy this plan and the inventory into the worktree.

**Phase 1: replay feature by feature.** Each step: cherry-pick the original commit, then apply that feature's hunks from the compatibility commits with `git show <compat> -- <paths> | git apply -3`. Resolve, adapt, then run `tsc` in each touched workspace and the feature's focused tests before the next step.

| Step | Feature commit                                                     | From                                                  | Adaptations (sections)                                     |
| ---- | ------------------------------------------------------------------ | ----------------------------------------------------- | ---------------------------------------------------------- |
| 1    | feat: restrict Google sign-in to a Workspace group                 | `7a191ac71` + Google-group paths of `b8b094f1c`       | `oauth.js` tenant middleware                               |
| 2    | feat: store MCP OAuth tokens in AWS or MongoDB                     | `5b289aa80` + token-store paths of all three          | §5.2 (erasure, `responses.js`, conflict sites), §5.4, §5.5 |
| 3    | fix: isolate MCP OAuth flows and tokens by deployment              | `bcc45389d` + `scope.ts` / handler / route-spec paths | §5.3                                                       |
| 4    | fix: recover stale MCP OAuth credentials                           | `5c37416f3`                                           | drop dead helpers                                          |
| 5    | feat: MCP elicitation                                              | `5b72fb35e` + elicitation paths of all three          | §5.1                                                       |
| 6    | feat: route the Gemini image tool through the Google reverse proxy | `aacf6a749` + `genai.spec.ts` of `5eeef0f84`          | `@google/genai`, `createSafeAgent`                         |
| 7    | feat: configurable Gemini aspect ratios and sizes                  | `cedd59906`                                           | —                                                          |
| 8    | feat: endpoint-level compaction configuration                      | `a555665ca`                                           | §5.4, §5.5, re-insertion points                            |
| 9    | fix: format MCP results for the agent's provider                   | `44607bcd8`                                           | —                                                          |
| 10   | fix: give agents their custom endpoint's default context window    | `89577d8bb`                                           | rewritten `useTokenLimits`                                 |
| 11   | fix: keep generated images within `maxToolResultChars`             | `ebeeb9f8f`                                           | §5.6, after phase 2                                        |
| 12   | docs: rebase reports                                               | the four reports and inventories                      | new report                                                 |

The compatibility commits split by path:

- **Google group** (`b8b094f1c`): `checkGoogleGroup*`, `middleware/index.js`, `routes/oauth*`, `strategies/googleGroup*`, `googleStrategy.js`.
- **Elicitation:**
  - all three commits: client components, store, hooks, frames, `useResumableSSE.ts`, `translation.json`, `MCPManager.ts`, `connection.ts`, `zod.ts`, `MCP.js`, `elicitation*`;
  - `a9767cfb3`: `controllers/agents/request.js`;
  - `5eeef0f84`: `MCP.spec.js`, `MCPElicitations.js`, `routes/mcp/elicitation.js`, `capabilities.test.ts`, the MCP `types/*`, `types/events.ts`, the data-provider files, `packages/api/src/index.ts`.
- **Token store and namespace:**
  - `tokens.ts`, `tokens.test.ts`, `handler.ts`, `handler.test.ts`, `scope.ts`, `MCPOAuthTokenStorage.test.ts`, `MCPOAuthRaceCondition.test.ts`;
  - `5eeef0f84`: `TokenStore.js`, `storage/*`, `tokenStoreFactory.ts`, `oauth/index.ts`, the data-schemas token and tool-approval files, `routes/__tests__/mcp.spec.js`.
- **Split at hunk level:** only `api/server/routes/mcp.js` mixes features. Its elicitation router line belongs to step 5; its token-store and namespace hunks belong to steps 2 and 3.
- **Gemini:** `5eeef0f84`'s `genai.spec.ts`.

**Phase 2: dependencies** (after 2026-11-22 16:00 UTC)

1. Regenerate the lockfile from upstream's and rewrite resolved URLs to canonical form.
2. Run `npm ci` against an empty cache in the container, and probe the new tarballs through Nexus.
3. Rebuild the agents patch (step 11).

**Phase 3: validation**

- **Builds:** `npm run build` (all workspaces, `packages/chat` included).
- **Type checks:** `tsc` or `typecheck` in every changed workspace.
- **Unit suites:** `packages/api`, `api`, `packages/data-schemas`, `packages/data-provider`, `packages/chat`, plus focused `client` suites (SSE, messages, MCP, token usage, compaction).
- **Static checks:** `npm run static-checks -- --against origin/main`, with the build-dependent gates run by hand as before.
- **Lighthouse:** `npm run lighthouse`. AGENTS.md asks for it on auth and config changes.
- **Manual smoke tests** in the new container:
  - Google login inside and outside the group;
  - MCP OAuth with the AWS backend, plus account deletion;
  - an elicitation form, live and after a reload;
  - per-endpoint compaction;
  - a custom endpoint's context gauge;
  - Gemini image generation through the proxy;
  - a wengoagent run with a generated image.

**Phase 4: report and switch.** Write `REBASE_REPORT_2026-11-2x.md` in the format of the previous ones. Move `main` to the result only after review. D9 decides publishing.

## 8. Deployment preview for v0.8.9

- **Image:** Node 24.22.3 Alpine. The Dockerfiles now copy `vendor/code` and `packages/chat` as well as the fork's `patches`.
- **Helm chart:** 3.x is a major version (bundled MongoDB and Redis authentication on by default). Production deploys chart 2.0.9 through Terraform; moving the image to v0.8.9 does not require the chart upgrade, which can be planned on its own.
- **`UPGRADING.md`:** check whether production needs either upstream procedure.
  - The MCP name reservation migration adds `tenantId` and a unique `{ name, tenantId }` index (`npm run migrate:mcp-reservations`), with a write gate.
  - The duplicate authorization repair (`config/repair-authorization-duplicates.js`).
- **MongoDB:** new indexes build at startup, including `messages { conversationId, user, updatedAt, _id }`, `toolcalls { user }` and `sessions { refreshTokenHash }`. This can be slow on a large `messages` collection.
- **Defaults that keep today's behaviour:**
  - Leave `interface.schedules.mcpConsent` unset: unauthorized schedules keep their MCP tools.
  - API-key runs default to `owner` mode.
  - Set `librechat.yaml` to config version 1.3.19 when convenient.
- **Encryption:**
  - Provider keys and plugin credentials are now written in the v3 format, which older replicas cannot read. Production runs one replica.
  - `decryptV2` rejects plaintext. The fork's token store decrypts only records flagged as encrypted, so `encryptBeforeStore: false` keeps working.
- **MCP:**
  - The SDK upgrade fixes a credential leak.
  - Elicitation stays process-local: keep a single API replica, or session affinity on `/api/mcp/elicitations`.
  - Keep `MCP_OAUTH_NAMESPACE`, `DOMAIN_SERVER` and the token-store configuration unchanged so existing token paths still resolve.

## Appendix: how this was established

- **Supersession:**
  - Upstream was searched for each feature's identifiers (`elicit`, `GOOGLE_WORKSPACE_GROUP`, token-store and namespace symbols, `summarization.ts`, `paramDefinitions` defaults, `withRunProvider`, `RECOGNIZED_PROVIDERS`).
  - The cherry-picked and dependency commits were compared with upstream's commits and lockfile.
  - The agents SDK fix was checked against the published 4.2.7 build and the 4.2.12 source on GitHub.
- **Conflicts:** the trial replay described in §4.
- **Semantic audit:** three read-only reviews of the token store and namespace, elicitation, and the agent-runtime and config commits. Their key claims were re-checked against `origin/main`: erasure's direct token calls, `responses.js:458`, `access.ts`, the `wrapTool` slot, the resume-sync path, the rebinding list, `z.record`, `@google/genai`.
- **Not run:** no build, `tsc` or test has run against the replay yet. The Zod 4 checks used a standalone script with Zod 4.6.7.
