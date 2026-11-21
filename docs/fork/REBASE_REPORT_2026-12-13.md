# LibreChat upstream rebase — 13 December 2026

The fork was replayed onto upstream `origin/main` at `bb7840412` (12 December 2026). The previous base was `4700c44eb` (19 November 2026), so 1,163 upstream commits were reviewed; upstream has published no release since `v0.8.9`. The chronological list is in [the upstream commit inventory](rebase-2026-12-13-upstream.txt).

The rule for this rebase: where upstream and the fork fix the same problem or ship the same feature, upstream's version is kept and the fork's is dropped. Two fork commits went that way, and the local backport branch of 3 December is superseded as a whole. The other eight commits have no upstream counterpart and were replayed, adapted where upstream moved the code they touch.

The rebase lives on branch `rebase/upstream-2026-12-13` in the main checkout. `main`, `openwengo/main` (both `b0957cffe`) and `backport/attachments-2026-12-03` were not changed.

## Commits

| Replayed as | Feature                                                    | From        |
| ----------- | ---------------------------------------------------------- | ----------- |
| `b1131ca24` | Restrict Google sign-in to a Workspace group               | `30475f3d6` |
| `a228089df` | MCP OAuth tokens in AWS or MongoDB, isolated by deployment | `d76040905` |
| `4a0d4afdc` | Recover stale MCP OAuth credentials                        | `14adfcfba` |
| `922ce0e71` | MCP elicitation                                            | `e45a0215f` |
| `4011c426d` | Gemini image tool via the Google reverse proxy and headers | `52694f540` |
| `e1aa55df7` | Configurable Gemini aspect ratios and sizes                | `ef35e808d` |
| `9243fdb90` | Endpoint-level compaction configuration                    | `7053104f1` |
| `847568b0d` | Give agents their custom endpoint's default context window | `e009dc0e7` |

## Dropped in favour of upstream

- **`7964c80eb` (MCP results formatted for the provider an agent runs on).** Upstream fixed the same bug three ways in early December: MCP tool images reach custom endpoints that accept them (#19389), image base64 is left out of the text for providers without image input (#19458), and Gemini on Vertex AI gets image parts (#19457, which also adds `vertexai` to the recognized providers). Upstream's design differs from the fork's on one point: a custom endpoint receives MCP images only when `fileConfig.endpoints.<name>.supportedMimeTypes` lists image types. The wengoagent endpoint needs that entry to keep showing MCP images to its model (see Deployment follow-up).
- **`748a53f27` (patch of `@librechat/agents` 4.2.12).** Upstream pins `@librechat/agents` 4.2.29, which contains LibreChat-AI/agents#765 (since 4.2.18): tool artifact images are budgeted apart from the result text. The patch, `patch-package`, the root `postinstall` and the Dockerfile `COPY patches` lines are gone with it.
- **`backport/attachments-2026-12-03`.** Its 35 cherry-picks are all in upstream; upstream's agents version is newer than the branch's 4.2.18 bump; and upstream added the same `cross-spawn` and `websocket-driver` floors to the root `overrides`.

## Adaptations to upstream

### Token store and namespace

- **OAuth callback.** Upstream moved the MCP OAuth callback into `@librechat/api` (`createMCPOAuthCallbackHandler`, `claimMCPOAuthCallback`, #19485). The route's token writes, rollbacks and post-authorization reconnect now take the store's methods. The fork's check that a callback's flow belongs to the server in its URL is dropped: upstream's claim performs it.
- **New token paths.** Upstream's scheduled MCP readiness check (`readinessDeps.connect` in `Schedules/mcp.js`) and the tool-approval storage in the chat and Responses controllers read through the store. No other new code reads or writes MCP OAuth tokens outside injected methods; the action OAuth and email-change token paths stay on MongoDB, as before.
- **Imports.** Upstream renamed the schedule consent storage to run grants (#18644); the store's exports sit next to the new names.

### Elicitation

- **Headless runs.** Upstream replaced the `schedule` run source with a generic `trigger` source carrying a subject (schedule, personal API key or event subscription). The marker that cancels elicitations at once now matches trigger runs that act for a subject, fresh or resumed. A delivery the server makes for itself, such as a queued turn, keeps its handler, since its chat may be open. Upstream's `bindRunGrantInvocation` (formerly `bindScheduledMCPInvocation`) still makes run-grant-bound calls headless.
- **Client.** Upstream moved `Part`, the tool renderers, `ContentParts` and `ToolCallGroup` into `@librechat/chat` (#18635, #19270 and the error cards in #18869). The app now adds the elicitation form with the package's documented extension point, `extendPartRenderers({ wrapTool })`, instead of its own renderer table. Keeping a tool group and its activity phase open while a form waits now goes through a new optional host hook, `MessagePartsHost.useOpenInputCalls`, read by the package's `ToolCallGroup` and phase cards like a pending approval; the predicate moved from the client store into the package (`hasOpenInputInPart`).
- **Frames.** Upstream removed the Assistants content frame (#19145), so the stream normalizer and the resume replay keep only the elicitation branches.

### Compaction

- **Schema.** Upstream added a `compaction` policy (`threshold`, `overflowRecovery`) to the summarization block. It moves above `baseEndpointSchema` with the other summarization schemas, and endpoint blocks merge it a level down, like `retainRecent` and `contextPruning`. Upstream also refactored `endpoints` into `endpointsSchema` (retired Assistants keys are dropped); `all` still omits `summarization`.
- **Queued compaction** (upstream #19170, compaction requested during a reply). It is offered while any endpoint keeps summarization on, like the summarize handlers; the run on an endpoint whose block turns it off never takes a queued request, because its resolved config disables compaction for that run.
- **Error card.** The context-overflow card moved into `@librechat/chat` (#18869). The compaction hint is now decided in the app's error host (`Error/host.ts`), with the same resolution as before: the conversation's endpoint, or for a saved agent its provider, then the deployment default.

### Smaller ones

- **Context window.** Upstream rewrote the context budget (#18905, #19461): an explicit limit now supplies the window only when the model's window is unknown. The endpoint's `paramDefinitions` default feeds that explicit limit, so an agent on wengoagent (unknown model names) runs with the declared 1M window, as before.
- **Stale credentials, Google group, Gemini tools.** Applied without conflicts. Upstream's changes to `socialLogin` (#19480) keep the five-argument callback the group check wraps.

## Environment

- **Dev image:** `librechat-devenv:bb7840412`, built from upstream's reference image for the target commit (`registry.librechat.ai/librechat-ai/librechat-dev:bb784041…`, Node 24.24.0, npm 11.21.3) plus the corporate CA and git. The previous override is saved as `../librechat-devenv/docker-compose.override.yml.4700c44eb`.
- **Commits** were made inside the container so the pre-commit hook (lint-staged, static checks) ran on each conflicted commit; clean cherry-picks run no hook.

## Validation

Run on 13 December 2026 in the compose dev stack (`librechat-devenv:bb7840412`, Node 24.24.0). MongoDB-backed suites ran on the host (Node 24.17.0, `mongod` from `~/.cache/mongodb-binaries`, glibc `sharp` unpacked into `node_modules/@img`).

**Install, build, type checks**

- `npm ci` through Nexus: every one of the 2,810 lockfile tarballs resolves (HEAD probe; the SheetJS CDN tarball answers HEAD with 403 and GET with the file, as before). No proxy-path URL in the lockfile.
- `npm run build`: all seven workspaces.
- `npx tsc --noEmit`: clean in `packages/data-provider`, `packages/data-schemas`, `packages/api`, `packages/chat`, `packages/client` and `client`. `packages/api` now needs an 8 GB heap, the value upstream's CI uses.
  - The first pass caught what the replay had left behind upstream's removals: a resolver spec still naming the retired Assistants endpoint (compaction), and in the elicitation commit, the chat package's frame-key type, which no longer listed `type` once content frames were removed, and spec assertions on the removed content handler. Each is fixed in its feature commit.
- Static checks against `origin/main` (154 files): ESLint, Prettier, import sorting, `package.json` validation, design-rule suppressions, CSS colour literals, path casing and circular dependencies pass. Each conflicted commit also passed the pre-commit hook in the container.

**Test suites**

| Workspace                | Scope                                                                                                                                        | Result                                                 |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `packages/api`           | CI selection, `src/mcp` and `src/agents` (host)                                                                                              | 451 of 453 suites, 14,032 tests pass, 2 suites skipped |
| `packages/api`           | CI selection, everything else (host)                                                                                                         | 744 of 749 suites pass, 2 skipped, 3 fail (below)      |
| `packages/api`           | `stored.integration.spec.ts` (MongoDB, host)                                                                                                 | passes                                                 |
| `api`                    | whole suite (host)                                                                                                                           | 342 suites, 7,996 tests pass, 20 skipped               |
| `packages/chat`          | whole suite                                                                                                                                  | 356 suites, 5,897 tests pass                           |
| `packages/data-schemas`  | the fork's specs: token, tool-approval grant, app service and resolution (host)                                                              | 4 suites, 422 tests pass                               |
| `packages/data-provider` | `config-schemas.spec.ts`                                                                                                                     | 307 tests pass                                         |
| `client`                 | the fork's specs: elicitation (form, hook, store, `Part`, tool group), content parts, token usage, error card, compaction hook, token limits | 11 suites, 348 tests pass                              |
| `config`                 | `delete-user` CLI (host)                                                                                                                     | 21 tests pass                                          |

- The three `packages/api` failures are environmental, not the rebase's. `pdf.spec.ts` passes in the container; the host lacks the glibc build of the canvas module pdf.js needs, as in November. `validation.spec.ts` and `recipients.spec.ts` (8 Anthropic PDF page-limit cases, upstream #19423) fail in the container too, and fail the same way on pristine upstream `bb7840412` here: the page-count child process returns no count, so validation lets the file through.
- One client test had to change: the elicitation cases of `Part.test.tsx` drew the package's real MCP tool card, which needs a query client, so they now draw the stand-in tool card the rest of the spec uses.

**Server boot**

- `npm run backend:dev` on the local data and the local `librechat.yaml` (AWS Parameter Store token backend) starts without error and serves `/health`. The token store makes no AWS call until an MCP sign-in, so AWS access was not exercised.
- `/oauth/google` asks for the Cloud Identity groups scope (Workspace group check on), and `POST /api/mcp/elicitations/:id/respond` is mounted (401 without a session).
- With the local `librechat.yaml` unchanged, all eight internal MCP servers were refused at boot (`Domain … is not allowed`, upstream #19377). With their `host:port` in `mcpSettings.allowedAddresses`, all initialize again; OAuth servers wait for sign-in, and the one server pointing at the host's loopback is unreachable from the container, as before.

**Not run**

- `npm run lighthouse` and Playwright.
- The rest of the `client` suite, the `packages/api` integration specs other than `stored.integration.spec.ts`, and the Redis cache-integration suites.
- Live checks: a chat on each provider, an MCP OAuth sign-in and an elicitation from a real server, AWS token storage, Google group membership.

## Deployment follow-up

Ordered by impact. The values file changes are prepared here, not applied.

1. **Internal MCP servers and actions (blocking).** Since upstream #19377, a destination on a private address is refused even when a domain rule in `allowedDomains` matches it; it must also be listed, as `host:port`, in `allowedAddresses`. 34 of production's 36 MCP servers resolve to private addresses, the Google Workspace servers among them, so without the list they all fail to initialize. Their OAuth metadata is served by the same hosts, so the same entries cover sign-in. Add every internal server under `mcpSettings.allowedAddresses` (`'<host>:443'`, or `:80` for the two plain-HTTP ones). Actions that call internal hosts need the same under `actions.allowedAddresses`; list production's with `db.actions.distinct('metadata.domain')` before the deploy. The local `librechat.yaml` now lists its own internal servers (original saved next to the dev image as `librechat.yaml.pre-rebase-1213`), and every local MCP server initializes again.
2. **`TRUST_PROXY` (blocking).** Its default moved from 1 to 0 (#19476): unset, the server ignores `X-Forwarded-For`, so every user behind ingress-nginx shares the ingress pod's IP for rate limits and logs. Production sets none. Add `TRUST_PROXY: "1"` to `global.librechat.env`, which keeps today's behaviour (one trusted hop, the ingress).
3. **MongoDB driver.** The driver moves to 7.9 and Mongoose to 9 (#19942). Driver 7.9 requires MongoDB 4.4 or later; confirm the production server version.
4. **MCP images on wengoagent.** With the fork's provider fix dropped, a custom endpoint receives MCP tool images only for the image types its own `fileConfig` entry lists (#19389); otherwise the model gets the text without the image (and without its base64, #19458). An endpoint's own `supportedMimeTypes` replaces the default list for uploads too, so the entry must repeat the default list to keep wengoagent's uploads unchanged:

   ```yaml
   fileConfig:
     endpoints:
       wengoagent:
         supportedMimeTypes:
           - '^(text\/(x-c|x-csharp|tab-separated-values|x-c\+\+|x-h|x-java|html|markdown|x-php|x-python|x-script\.python|x-ruby|x-tex|plain|css|vtt|javascript|csv|xml|calendar))$'
           - '^application\/(vnd\.ms-excel|msexcel|x-msexcel|x-ms-excel|x-excel|x-dos_ms_excel|xls|x-xls|vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet|vnd\.ms-excel\.sheet\.macro[Ee]nabled\.12|vnd\.ms-excel\.sheet\.binary\.macro[Ee]nabled\.12)$'
           - '^(application\/(epub\+zip|csv|json|msword|pdf|x-tar|x-sh|x-zip-compressed|typescript|sql|yaml|x-parquet|vnd\.apache\.parquet|vnd\.coffeescript|vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|presentationml\.(presentation|template)|spreadsheetml\.sheet)|vnd\.oasis\.opendocument\.(text|spreadsheet|presentation|graphics)|xml|zip))$'
           - '^image\/(jpeg|gif|png|webp|heic|heif)$'
           - '^video\/(mp4|avi|mov|wmv|flv|webm|mkv|m4v|3gp|ogv)$'
           - '^audio\/(mp3|mpeg|mpeg3|wav|wave|x-wav|ogg|vorbis|mp4|m4a|x-m4a|flac|x-flac|webm|aac|wma|opus)$'
           - '^image\/(svg|svg\+xml)$'
           - '^message\/rfc822$'
   ```

5. **Migrations.**
   - `npm run migrate:agent-mcp-grants -- --dry-run`, then without `--dry-run` (#20043). Agents now reach a user-created (database) MCP server through a grant bound to that server's identity; agents saved before carry only its name. Servers from `librechat.yaml` are not affected.
   - `npm run migrate:agent-favorite-counts` (#19158) is optional: until it runs, the marketplace's popular sort counts favourites as before.
   - `migrate:azure-blob-urls` concerns Azure Blob storage only; production stores files locally.
6. **Image and dependencies.** Node 24.24.0. The Dockerfiles no longer copy `patches/`, and the root `postinstall` (`patch-package`) is gone. Every lockfile tarball resolves through Nexus (2,810 checked). The lockfile pins `@librechat/agents` 4.2.29, published 12 December 17:01 UTC: `npm ci` installs locked versions whatever their age, but the managed 3-day release-age policy would only resolve it from 15 December 17:01 UTC. Every other package the lockfile adds is older than 3 days.
7. **Removed or changed upstream behaviour to be aware of.**
   - The Assistants API is removed (#19145) and `endpoints.assistants`/`azureAssistants` are ignored. Production configures none (its `assistants-*` model specs point at agents).
   - Agents API runs (`/api/agents/v1/chat/completions`, `/api/agents/v1/responses`) are rate limited by default (#20112): 40 runs per minute per user and per API key, and a cap on concurrent runs (`AGENT_RUN_*`). Check this against wengoagent's use of LibreChat's Agents API, if any.
   - The server refuses the published example values of `JWT_SECRET` and `JWT_REFRESH_SECRET` (#19553). The local ones are custom; production's should be too.
8. **Unchanged from the previous deploy.** Keep `MCP_OAUTH_NAMESPACE`, `DOMAIN_SERVER` and `auth.tokenStore`; elicitation is still process-local (single replica or session affinity on `/api/mcp/elicitations`). `maxToolResultChars: 8000000` on wengoagent stays until rollback to a build older than 4.2.18 is ruled out.
9. **Publishing.** `openwengo/main` equals local `main` (`b0957cffe`). Moving it to this branch rewrites a shared branch: push a backup branch first (for example `backup/pre-upstream-rebase-2026-12-13` at `b0957cffe`).
