# LibreChat upstream rebase — 28 December 2026

The fork was replayed onto upstream `origin/main` at `991b5a5fd2` (27 December 2026), three days after the `v0.9.0-rc1` tag. The previous base was `bb78404120` (12 December 2026), so 1,257 upstream commits were reviewed. The chronological list is in [the upstream commit inventory](rebase-2026-12-28-upstream.txt).

The rule is the same as last time: where upstream and the fork fix the same problem or ship the same feature, upstream's version is kept. One fork commit went that way (Vite). The two `mcpAuto` commits are now one. The others have no upstream counterpart and were replayed, adapted where upstream moved the code they touch.

The rebase lives on branch `rebase/upstream-2026-12-28`. The previous fork tip (`79b32c11da`) is kept as `backup/pre-upstream-rebase-2026-12-28`.

## Commits

| Replayed as  | Feature                                                                | From                       |
| ------------ | ---------------------------------------------------------------------- | -------------------------- |
| `94c0693457` | Restrict Google sign-in to a Workspace group                           | `b1131ca246`               |
| `6f67f98703` | MCP OAuth tokens in AWS or MongoDB, isolated by deployment             | `a228089df6`               |
| `78b8c8ebf7` | Recover stale MCP OAuth credentials                                    | `4a0d4afdc2`               |
| `aa06efc491` | MCP elicitation                                                        | `922ce0e71d`               |
| `ec1c4d42d5` | Gemini image tool via the Google reverse proxy and headers             | `4011c426d5`               |
| `f38a6d807f` | Configurable Gemini aspect ratios and sizes                            | `e1aa55df70`               |
| `7da2277b47` | Endpoint-level compaction configuration                                | `9243fdb908`               |
| `fe3fda2c65` | Give agents their custom endpoint's default context window             | `847568b0de`               |
| `19f951ed14` | Fork rebase reports                                                    | `30b8fadbf6`               |
| `b8a90d17e5` | `{{LIBRECHAT_AGENT_NAME}}` header placeholder                          | `0af602e827`               |
| `5bb29a6424` | `mcpAuto`: the user's connected MCP servers, with a per-server opt-out | `420985d12c`, `79b32c11da` |

**Dropped in favour of upstream:** `a5f4bf89f8` (Vite 8.3.8 for the dev server advisory). Upstream requires `vite ^8.3.8` itself.

## Adaptations to upstream

### Google sign-in

- **`@googleapis/cloudidentity` moves from 16 to 25.** Version 16 needs `gaxios` 6 and `google-auth-library` 9. Upstream now has `gaxios` 7 and `google-auth-library` 10 at the root, plus an override on `gaxios`, and npm resolved the old client to them. The client then failed to load, and `routes/oauth.js` loads it, so the server would not have started. Version 25 is written for `gaxios` 7 and gets its own nested copies. The calls the fork makes are unchanged.

### Token store

- **Runs outside the web process.** Upstream can execute agent runs in a second process, the agent host. Wiring that is built while its module loads now takes `deferTokenStore`, which finds the configured store at each call.
- **Limitation:** the optional agent host does not initialize the fork's token store. Do not turn on `endpoints.agents.host` together with `auth.tokenStore` before that is written.

### Elicitation

- **MCP SDK 2.** Upstream moved to `@modelcontextprotocol/client` 2.6. The handler uses the new request-handler signature, and takes the cancellation signal from the request context.
- **Protocol revision 2026-07-28.** A server set to the new `protocol: auto` (#21665) is not told that LibreChat answers elicitations: on that revision a question comes back as the tool's result, which nothing here answers yet. Such a call fails at once, as it does upstream.
- **Limitation:** pending elicitations are still held by one process: use a single replica, or session affinity on `/api/mcp/elicitations`. They do not work across the agent host.

### Compaction

- **Upstream's new credential checks.** A run now checks who set the address and the key of its summarizer, and reads only the top-level block. With an endpoint block those checks would have refused the block's own address or key. They now read the configuration resolved for each agent (`withEndpointSummarization`, `loadSummaryServiceKeys`), and the new tests fail without it.
- **Agents API.** Upstream moved Chat Completions and Responses runs into `packages/api/src/agents/remote`. The availability check moved there too.

### `mcpAuto`

- **Stored sign-in check.** Upstream's check takes its token lookup as an argument and can answer "unknown". The automatic selection passes the fork's store. A server whose sign-in state is unknown is left out of that message and checked again on the next one, instead of being remembered as not connected for 15 minutes.
- **Confirmations.** Upstream moved the capture of a pending approval to `hitl/capture.ts`. It takes an optional `autoApproval`, which gives the approval card its reason.
- **Browser preferences.** Upstream now keeps browser storage per account. The Auto switch and the servers turned off by hand follow: they are cleared when another person signs in on the same browser.
- **Limitation:** upstream's OpenID middleware refreshes a session before a turn when one of its MCP servers forwards the user's token. It does not see a server that `mcpAuto` adds to the second conversation of a side-by-side chat. This concerns OpenID session sign-in only.

## Validation

Run on 28 December 2026. Builds, static checks, the server and the IPv6 tests ran in the compose dev stack (`librechat-devenv:991b5a5fd`, Node 24.24.0). The other tests ran on the host, which has a MongoDB build for them.

**Install, build, checks**

- `npm ci` installs the lockfile, and all 2,823 packages in it download through the corporate registry. The only version range the fork's additions leave unmet comes from upstream's own `glob` override. `bun.lock` was rebuilt with `npm run b:lock`.
- `npm run build:packages` and `npm run build:client` succeed.
- `npx tsc --noEmit` is clean in `packages/data-provider`, `packages/data-schemas`, `packages/api`, `packages/chat`, `packages/client` and `client`.
- Static checks against `origin/main` (257 files) pass: ESLint, Prettier, import sorting, `package.json` validation, design-rule suppressions, CSS colour literals, path casing, circular dependencies and unused translation keys.

**Test suites, each run in full**

| Workspace                | Result                                                                             |
| ------------------------ | ---------------------------------------------------------------------------------- |
| `packages/api`           | 1,532 of 1,537 suites, 42,959 tests pass (CI selection, without integration specs) |
| `api`                    | 371 of 375 suites, 8,654 tests pass                                                |
| `client`                 | 1,071 suites, 16,053 tests pass                                                    |
| `packages/chat`          | 404 suites, 7,029 tests pass                                                       |
| `packages/data-provider` | 121 suites, 4,802 tests pass                                                       |
| `packages/client`        | 116 suites, 1,509 tests pass                                                       |
| `packages/data-schemas`  | 284 suites, 9,778 tests pass (4 suites skipped)                                    |
| `config`                 | 15 suites, 112 tests pass                                                          |

Every file that failed in a full run passes on its own, and none of the failures comes from the rebase:

- `packages/api`, five files: four need an IPv6 loopback address, which the host does not have (`documentUrl`, `hardenedFetch.behavior`, `MCPConnectionStoredProxy`, `socks`), and the subprocess of `pdf.spec.ts` was killed on the host. All five pass in the container.
- `api`, four files: three timed out while the machine was overloaded and pass when run alone. `EndpointService.env.spec.js` trips over an empty, git-ignored `api/data/auth.json` in this checkout and passes without it.

**Browser tests** (Playwright, mock providers): the `mcpAuto` and MCP Servers chip specs, 8 tests, pass.

**Server boot**

- `npm run backend:dev` on the local data and the local `librechat.yaml` serves `/health` after about 20 seconds. Every MCP server initializes except the one that points at the host's loopback, which the container cannot reach.
- `/oauth/google` asks for the Cloud Identity groups scope, and `POST /api/mcp/elicitations/:id/respond` answers 401 without a session.

**Not run**

- The rest of the Playwright suite, `npm run lighthouse`, and the integration specs that need Redis or other services.
- The unused npm package check (`depcheck` is not installed here).
- Live checks: a chat on each provider, a Google sign-in with the group check against the new client version, an MCP OAuth sign-in with tokens in AWS, and an elicitation from a real server.

## Deployment follow-up

Ordered by impact. The production values and the local `librechat.yaml` both pass the new configuration schema unchanged. Nothing here has been applied.

1. **Agents API clients: an empty answer is now an error.** A Chat Completions or Responses call whose model wrote nothing returns status 502 (`model_no_answer` or `model_tool_call_failed`) instead of 200 with an empty text. A program that retries on 502 can repeat what the agent's tools already did; the response carries `x-should-retry: false`, which the official OpenAI clients follow.
2. **Links that send a prompt.** `?prompt=…&submit=true` now fills the message box without sending (#20265). Set `interface.autoSubmitFromUrl: true` to keep the previous behaviour, if internal tools use such links.
3. **MCP grants on shared agents.** Run `npm run migrate:agent-mcp-grants:dry-run` after the deploy. The version of this migration run after the previous rebase removed the names of servers it could not bind, and #21306 fixed that. It only matters for servers created in the UI, not for those in `librechat.yaml`. A name that was already removed does not come back: if a shared agent lost such a server, its owner adds the tool again.
4. **Settings saved in the admin panel.** Endpoint addresses saved there must be public or listed in `endpoints.allowedAddresses` (#20996), and a `${VARIABLE}` is used only at addresses that `librechat.yaml`, the environment or `envDestinations` gives it. After the deploy, search the log for `is not available: it was saved in the admin panel` and `Summarization is disabled for agents on`. Endpoints defined in `librechat.yaml` are not affected.
5. **Role cache.** Upstream asks to stop every older server before the new version takes traffic (#20267). This concerns replicas that share a Redis cache; production runs one replica without Redis.
6. **Image build.** The Dockerfiles use BuildKit cache mounts and take `uv` 0.14.0 from `ghcr.io` by digest. `uv` now trusts the system certificate store, so the corporate CA has to be installed there for `uvx` MCP servers. Node stays at 24.24.0.
7. **Slack channels** with their own bot token need the `users:read` scope. Not used by the fork today.
8. **Unchanged.** Keep `MCP_OAUTH_NAMESPACE`, `DOMAIN_SERVER` and `auth.tokenStore`. `config/migrate-slack-workspaces.js` and the agent host are optional and not needed.
9. **Publishing.** Moving the fork's `main` to this branch rewrites a shared branch: push the backup branch first, then use `--force-with-lease`.

Upstream now documents its own upgrade steps in [UPGRADING.md](../../UPGRADING.md).
