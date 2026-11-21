# LibreChat upstream rebase — 21 November 2026

The fork was replayed onto upstream `origin/main` at `4700c44eb` (19 November 2026), which includes the `v0.8.9` release (`d4e85d220`, 17 November). The previous base was `e1dfc1044` (6 October 2026), so 921 upstream commits were reviewed. The chronological list is in [the upstream commit inventory](rebase-2026-11-21-upstream.txt), and the analysis and decisions that preceded the work are in [the rebase plan](REBASE_PLAN_2026-11-21.md).

The fork is now one commit per feature: the three earlier "adapt retained integrations" commits were folded into the features they adapted. Two commits are dropped because upstream ships them:

- `c5c7dfc41` (DOMPurify / ip-address) is upstream's #17379, included as `94ae8a419`.
- `ecdcb753b` (proxy-addr / handlebars floors): upstream's lockfile now resolves `proxy-addr` 2.0.8 and `handlebars` 4.7.10.

The original tip, `c5c7dfc41`, is preserved as `backup/pre-upstream-rebase-2026-11-21`. The rebase lives on branch `rebase/upstream-2026-11-21` (worktree `../LibreChat-rebase-1121`); `main` and `openwengo/main` were not changed. The reports and inventories of the earlier rebases moved from the repository root and `docs/` to `docs/fork/`.

## Commits

| Replayed as | Feature                                                     | From                                                                    |
| ----------- | ----------------------------------------------------------- | ----------------------------------------------------------------------- |
| `30475f3d6` | Restrict Google sign-in to a Workspace group                | `7a191ac71` + Google-group parts of `b8b094f1c`                         |
| `d76040905` | MCP OAuth tokens in AWS or MongoDB, isolated by deployment  | `5b289aa80`, `bcc45389d` + token-store and namespace parts of all three |
| `14adfcfba` | Recover stale MCP OAuth credentials                         | `5c37416f3` + its parts of `a9767cfb3` and `b8b094f1c`                  |
| `e45a0215f` | MCP elicitation                                             | `5b72fb35e` + elicitation parts of all three                            |
| `52694f540` | Gemini image tool via the Google reverse proxy and headers  | `aacf6a749` + `genai.spec.ts` of `5eeef0f84`                            |
| `ef35e808d` | Configurable Gemini aspect ratios and sizes                 | `cedd59906`                                                             |
| `7053104f1` | Endpoint-level compaction configuration                     | `a555665ca`                                                             |
| `7964c80eb` | Format MCP results for the provider an agent runs on        | `44607bcd8`                                                             |
| `e009dc0e7` | Give agents their custom endpoint's default context window  | `89577d8bb`                                                             |
| `748a53f27` | Keep generated images that fit `maxToolResultChars` (patch) | `ebeeb9f8f`                                                             |

Each file a single feature owns took the fork's net diff (original commit plus every adaptation); files shared by several features took each feature's hunks in turn. Elicitation hunks that the 8 October adaptation had removed again (`request.js`, the MCP `types/*`) therefore no longer appear at all. The token store and the deployment namespace became one commit, because the namespace scopes the store's own methods and the tests written in October assume both.

## Adaptations to upstream

### Token store and namespace

- **Account erasure.** Upstream moved erasure into `packages/api/src/user/erasure.ts`, which deleted tokens with the raw MongoDB method and listed a removed MCP server's credential holders with a direct `Token.distinct` on unscoped identifiers. With the AWS backend, a deleted account's tokens stayed in AWS, and on any backend the holders' credentials were not revoked. `createTokenStoreErasureMethods` (`storage/erasure.ts`) now deletes from the store, then MongoDB, and lists holders through the store within the owner's tenant. `TokenStore.js` exposes it, and all three entry points use it: `UserController.js`, the admin users route and the `delete-user` CLI, which now initializes the token store from the base config.
- **Responses API approvals.** `responses.js` passed the raw `db` as tool-approval storage, so reviewed OAuth MCP calls there would have failed the OAuth-epoch check. It now uses `getToolApprovalStorage()`, like the chat controller.
- **Flow access (`access.ts`, #17408).** Upstream's new HTTP flow-access check compared only `userId`. It now checks ownership within the deployment namespace, and still refuses `system` flows. The fork's own `|| system` allowance was dropped.
- **Gaps closed while there:** tenant flow IDs now carry the namespace (`<ns>:tenant:…`; the parser still accepts the old form); the OAuth persistence lease (`getMCPOAuthLeaseId`) is keyed by namespace, as the refresh lease already was; before `initializeTokenStore` runs (CLIs), the default methods are deployment-scoped MongoDB, built on first use so the namespace is read after the environment loads; MongoDB's holder listing filters by tenant like upstream's.
- **Config.** `auth.tokenStore` is a deployment-only path: admin config writes skip it, since it is read once at startup. Under Zod 4, `.default()` inside `.partial()` now produces values, so the redundant `.partial()` calls were removed and the parsed defaults are pinned in a test. The factory and AWS stores take the schema's input type.
- **Dependencies.** The AWS clients are peer dependencies of `@librechat/api`, provided by `api/`, as upstream does for its other AWS SDK clients. They are pinned at 3.1095.0, the version that shares the SDK core already in the tree; the latest would have nested a second copy of it.

### Elicitation

- **Server.** The handler is passed in upstream's restructured `invokeTool` call. It registers after the request headers are set and is released in `finally`. The SDK request handler has its own `subscribeToElicitations()`, next to upstream's split listeners.
- **Headless runs.** Upstream's `unattended` (Agents API runs nobody follows) gets no handler, nor does any scheduled run, fresh or resumed. Before, only consent- or key-bound schedule invocations were headless, so a legacy schedule's elicitation waited until a timeout. `markHeadlessElicitations` marks the run's request context when the agent client is initialized, and `MCP.js` reads the mark. The marker takes the execution context structurally, which keeps `@librechat/api` free of an import cycle.
- **Client, moved to `@librechat/chat`.** Frame normalization lives in the package's `frames.ts`. Live frames are dispatched in `resumable/frames.ts`, and frames buffered across a resume in `resumable/sync.ts`, ahead of the content handler. They reach an optional `elicitations` group on `ResumableHost`, which the client supplies (`useElicitationHost`) over its Jotai atom. Side chats get them through the event applier's beside frames. The form renders under any tool card through the `wrapTool` renderer slot, so the package's `ToolCall.tsx` is upstream's.

### Compaction

- The summarization schemas move above `baseEndpointSchema` with upstream's two-argument `z.record` (Zod 4). The resolver is wired into upstream's reshaped `initializeAgent`, `endpoints.ts` (after the new Vertex block), `request.js` and `responses.js`.
- **Endpoint blocks are librechat.yaml's only.** A block picks where the summarizer sends requests, and the credential they carry, and upstream protects only the top-level `summarization.parameters` against credential rebinding by admin config layers. The named endpoints' blocks are base-only paths now, and custom endpoints' blocks are held by name when layers merge (`preserveBaseOnlyPaths`). The example config says so. Current use, YAML `enabled` toggles, is unaffected.
- **Client.** The error renderer resolves the conversation's agent from the saved-agents map, after upstream's rename of the transcript agents map.

### Smaller ones

- **Context window.** The endpoint default applies after upstream's `extractLibreChatParams` and keeps upstream's `Math.min(…, sharedInputLimit)` cap. The client mirror is re-implemented in upstream's rewritten `useTokenLimits`, and its tests were added to upstream's spec.
- **Provider formatting.** Upstream's #18000 test used `vertexai` as an unknown provider; it now uses a real unknown name, since the fork makes Vertex a recognized provider.
- **Gemini image tool.** `@google/genai` is a peer dependency of `@librechat/api` again, for its type. The agent running the tool now resolves `{{LIBRECHAT_AGENT_ID}}` in the Google header templates (#18113).
- **Agents SDK patch.** Rebuilt as `patches/@librechat+agents+4.2.12.patch`, with the same change. `artifacts.test.ts` fails on unpatched 4.2.12 and passes with the patch, and a clean `npm ci` applies it through the root `postinstall`.

## Environment

The work used a separate compose project (`librechat-rebase`, git-ignored `docker-compose.override.yml` in the worktree), so the existing local stack stayed intact:

- **API image:** upstream's reference dev image for the target commit, `registry.librechat.ai/librechat-ai/librechat-dev:4700c44eb…` (Node 24.22.3, npm 11.19.1), plus `ca-certificates`, the Mybestpro root CA and `git` (`~/Devel/librechat-devenv/Dockerfile`). Node and npm trust the internal MCP servers and the npm route: TLS was checked against all six HTTPS MCP hosts in `librechat.yaml`.
- **User and mounts:** every service runs as the host user, so `node_modules`, `dist` and logs stay user-owned. The main repository's `.git` is mounted read-only for the worktree, and Turbo's cache stays in the worktree.
- **Data:** a snapshot copy of the local MongoDB data. The stack uses the same host ports as the old one, so run one at a time.

## Validation

All runs used the `librechat-rebase` stack. Builds, type checks, lint and suites without MongoDB ran in the container; MongoDB-backed suites ran on the host (Node 24.17.0, `mongod` from `~/.cache/mongodb-binaries`), with `sharp`'s glibc binaries unpacked into the worktree's `node_modules`.

**Builds, type checks, dependencies**

- `npm run build`: all seven workspaces, `packages/chat` included.
- `npm run typecheck`: all seven workspaces clean, and the static checks' TypeScript gate passes. Pristine upstream was checked first and is clean too.
- `npm ci` against an empty cache, through Nexus: 3,052 packages, no blocked tarball and no proxy-path URL. `patch-package` applied `@librechat/agents@4.2.12`.

**Test suites**

| Workspace                                           | Result                                |
| --------------------------------------------------- | ------------------------------------- |
| `packages/api`, CI selection (integration excluded) | 27,539 passed, 71 skipped (see below) |
| `api`, whole suite                                  | 7,446 passed, 18 skipped, 318 suites  |
| `packages/data-schemas`                             | 6,022 passed, 86 skipped, 170 suites  |
| `packages/data-provider`                            | 3,364 passed, 88 suites               |
| `packages/chat` (after the elicitation step)        | 4,198 passed, 256 suites              |
| `client`, whole suite                               | 12,599 passed, 807 suites             |
| `config/` migration and CLI tests (host)            | 56 passed, 4 skipped                  |

- **`packages/api`:** 14 suites failed in the full run, because the static checks rebuilt `dist` in the container while those suites were loading it. Rerun alone, 12 pass on the host. The other two pass in the container: `libreoffice.spec.ts` (the host has LibreOffice on `$PATH`, as in October) and `pdf.spec.ts` (the host lacks the glibc build of the canvas module behind pdf.js's `DOMMatrix`).
- **The three `ToolService.spec.js` failures reported in October** now pass.

**New or changed coverage**

- Token store: erasure through the store (helper, controller and CLI wiring), tenant-filtered holder listing (MongoDB), namespace-aware flow access including other deployments' flows, namespaced tenant flows and persistence lease, `auth.tokenStore` defaults and its deployment-only path, Responses API approvals reading through the store, and the reconnect manager taking the store.
- Elicitation: headless marking (unit and `MCP.spec.js`: unattended and scheduled runs get no handler), the package's frame normalization, live and resume dispatch, side chats, and the form under the tool card through `wrapTool`, open and closed.
- Compaction: endpoint `summarization` blocks held to librechat.yaml for named and custom endpoints.
- Gemini: agent placeholders in the Google header templates.
- Agents SDK patch: fails unpatched, passes patched.

**Static checks** (`scripts/static-checks.mts --against origin/main --full`)

- Passing: ESLint, Prettier, import sorting, `package.json` validation, design-rule suppressions, CSS colour literals, circular dependencies, TypeScript, unused i18n keys. Config migration tests pass on the host (MongoDB).
- They caught an import cycle that my elicitation marker introduced, and a type error in its first fix; both are fixed in the elicitation commit.
- The unused-package gate was not run (`depcheck` is not installed).

**Server boot**

- `npm run backend` on the snapshot data with the local `librechat.yaml` (AWS token store, Google with `GOOGLE_WORKSPACE_GROUP`) starts and serves `/health`, `/api/config` and the frontend.
- MCP servers initialize, including the internal `*.k8sprod.aws.mybestpro` hosts over TLS.
- `/oauth/google` requests the Cloud Identity groups scope.

**Not run**

- `npm run lighthouse`.
- Playwright end-to-end tests.
- `packages/api` `*.integration.*` suites and the Redis cache-integration suites.
- Live checks: AWS token storage, Google group membership, and an elicitation from a real MCP server.
- CI and a remote review.

## Deployment follow-up

- **Image:** Node 24.22.3. The Dockerfiles now copy `vendor/code`, `packages/chat` and the fork's `patches/`; `npm ci` must run the root `postinstall` (`patch-package`).
- **Corporate registry:** a clean `npm ci` through Nexus passes; no tarball is blocked.
- **Helm chart:** 3.x is a major version (bundled MongoDB and Redis authentication on by default). The image does not require it.
- **`UPGRADING.md`:** check whether production needs the MCP name reservation migration (`npm run migrate:mcp-reservations`) or the duplicate authorization repair.
- **MongoDB:** new indexes build at startup, including `messages { conversationId, user, updatedAt, _id }`.
- **Defaults that keep today's behaviour:**
  - leave `interface.schedules.mcpConsent` unset;
  - API-key runs default to `owner`;
  - bump `librechat.yaml` to config version 1.3.19 when convenient.
- **MCP OAuth at the switch:**
  - Tenant flow IDs and the OAuth persistence lease now include the deployment namespace, so an OAuth sign-in in progress during the deploy may have to be restarted.
  - Keep `MCP_OAUTH_NAMESPACE`, `DOMAIN_SERVER` and the token-store configuration unchanged.
- **Elicitation:** still process-local, so use a single API replica or session affinity on `/api/mcp/elicitations`. Scheduled runs now cancel elicitations at once.
- **Compaction:** set endpoint `summarization` blocks in `librechat.yaml`; admin config overrides of them are ignored.
- **Publishing (D9):** `openwengo/main` equals the old `main`, so publishing in place rewrites a shared branch. Push `backup/pre-upstream-rebase-2026-11-21` first.
