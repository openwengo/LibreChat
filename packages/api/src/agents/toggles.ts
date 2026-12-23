/**
 * @fileoverview Model-spec ↔ user-toggle reconciliation for ephemeral agents.
 *
 * A model spec's tool flags (`webSearch`, `executeCode`, `mcpServers`, …) are
 * DEFAULTS the chat badge row is seeded from, not mandatory additions: once
 * the client sends an explicit toggle for a capability, that toggle decides.
 * A spec that gives the user no control over its tools (`hideBadgeRow`, or
 * `showInMenu: false`) keeps authority over every capability it configures.
 *
 * Shared by both ephemeral loaders — `loadEphemeralAgent` (primary) and
 * `loadAddedAgent` (multi-convo) — so the two resolve identically.
 *
 * @module packages/api/src/agents/toggles
 */

import { logger } from '@librechat/data-schemas';
import {
  Tools,
  SPEC_TOOL_TOGGLES,
  resolveSpecToolFlag,
  resolveSpecMcpServers,
} from 'librechat-data-provider';
import type { AgentToolOptions, TEphemeralAgent, TModelSpec } from 'librechat-data-provider';
import type { ConnectedServerResolver, ConnectedUser } from '~/mcp/connected';
import type { ChatSelectableLookup } from '~/mcp/utils';
import type { ParsedServerConfig } from '~/mcp/types';
import { ASK_USER_QUESTION_TOOL_NAME } from '~/agents/hitl/askUserQuestionTool';
import { synthesizeBackgroundToolOptions } from '~/agents/background';
import { synthesizeDeferralToolOptions } from '~/agents/deferral';
import { mergeSynthesizedToolOptions } from '~/agents/selection';
import { classifyChatSelectableMCPServers } from '~/mcp/utils';
import { synthesizeIntentToolOptions } from '~/agents/intent';

/** Tool id equipped for each spec-configurable capability. */
const TOOL_NAMES: Record<string, string> = {
  web_search: Tools.web_search,
  file_search: Tools.file_search,
  execute_code: Tools.execute_code,
  memory: Tools.memory,
  ask_user_question: ASK_USER_QUESTION_TOOL_NAME,
};

export type EphemeralToolSource = Pick<
  TEphemeralAgent,
  'web_search' | 'file_search' | 'execute_code' | 'memory' | 'ask_user_question'
>;

export type SpecToolSource = Pick<
  TModelSpec,
  'webSearch' | 'fileSearch' | 'executeCode' | 'memory' | 'askUserQuestion'
>;

/**
 * Resolves the tool ids an ephemeral agent is equipped with, taking the model
 * spec as the default for each capability and the request's explicit toggle as
 * the decision. Downstream gating (admin capabilities, `createRun`'s HITL and
 * subagent filters) still applies to every id returned here.
 */
export function resolveEphemeralTools(
  ephemeralAgent: EphemeralToolSource | null | undefined,
  modelSpec: SpecToolSource | null | undefined,
): string[] {
  const tools: string[] = [];
  for (const [toggleKey, specKey] of SPEC_TOOL_TOGGLES) {
    if (resolveSpecToolFlag(ephemeralAgent?.[toggleKey], modelSpec?.[specKey])) {
      tools.push(TOOL_NAMES[toggleKey]);
    }
  }
  return tools;
}

/** The selection each request body carried before a loader published over it. */
const requestedMCPSelections = new WeakMap<TEphemeralAgent, string[]>();

/**
 * Publishes the servers a request actually uses onto its body, where the
 * instruction path reads them, while keeping the user's own selection for
 * `withRequestedMCPSelection`: the added pane resolves its spec against what
 * the user picked, not against the primary spec's pins.
 */
export function publishEphemeralMCPServers(requestAgent: TEphemeralAgent, servers: string[]): void {
  if (Array.isArray(requestAgent.mcp) && !requestedMCPSelections.has(requestAgent)) {
    requestedMCPSelections.set(requestAgent, requestAgent.mcp);
  }
  requestAgent.mcp = servers;
}

/** The request's toggles with the MCP selection the user sent, before any publish. */
export function withRequestedMCPSelection(
  requestAgent: TEphemeralAgent | null | undefined,
): TEphemeralAgent | undefined {
  if (requestAgent == null) {
    return undefined;
  }
  const requested = requestedMCPSelections.get(requestAgent);
  return requested == null ? requestAgent : { ...requestAgent, mcp: requested };
}

type AccessibleMCPServers = (
  userId: string,
  role?: string,
) => Promise<Record<string, ParsedServerConfig>>;

export interface EphemeralMCPServerSources
  extends Omit<ChatSelectableLookup, 'getAccessibleMCPServers'> {
  getAccessibleMCPServers?: AccessibleMCPServers;
  /** The request's MCP picker selection, after spec authority was applied. */
  selected: string[] | null | undefined;
  /** The spec's configured servers. */
  specServers: string[] | null | undefined;
  /** The spec's `mcpAuto`: add the servers the user can use without being asked. */
  auto?: boolean | string[];
  /** The request's own say over `auto`: whether it is on, and the servers kept out of it. */
  toggles?: Pick<TEphemeralAgent, 'mcp_auto' | 'mcp_excluded'> | null;
  /** The request's user, whose placeholders `auto` resolves server URLs with. */
  user?: { id?: string; role?: string } | null;
  /** Omitted, `auto` adds nothing. */
  getConnectedMCPServers?: ConnectedServerResolver;
}

function hasId(user: EphemeralMCPServerSources['user']): user is ConnectedUser {
  return typeof user?.id === 'string' && user.id !== '';
}

/**
 * The spec's `mcpAuto` as the request leaves it. The user can only narrow it: a
 * request cannot turn on what its spec does not offer.
 */
export function resolveAutoSelection(
  auto: TModelSpec['mcpAuto'],
  toggles: Pick<TEphemeralAgent, 'mcp_auto'> | null | undefined,
): true | string[] | undefined {
  if (auto == null || auto === false || toggles?.mcp_auto === false) {
    return undefined;
  }
  return auto;
}

/** The accessible servers `mcpAuto` may consider once the user's exclusions are left out. */
function withoutExcluded(
  accessible: Record<string, ParsedServerConfig>,
  excluded: unknown,
): Record<string, ParsedServerConfig> {
  if (!Array.isArray(excluded) || excluded.length === 0) {
    return accessible;
  }
  const names = new Set<unknown>(excluded);
  return Object.fromEntries(Object.entries(accessible).filter(([name]) => !names.has(name)));
}

/** One accessibility lookup per resolution, shared by the picker narrowing and `auto`. */
function onceAccessible(lookup?: AccessibleMCPServers): AccessibleMCPServers | undefined {
  if (lookup == null) {
    return undefined;
  }
  let pending: ReturnType<AccessibleMCPServers> | undefined;
  return (userId, role) => (pending ??= lookup(userId, role));
}

/**
 * Resolves the MCP servers an ephemeral agent is equipped with. The picker's
 * selection is narrowed to what the picker may offer and, whenever the request
 * sends one, decides among those servers: an empty selection is a deselection.
 * Spec servers the picker cannot offer were never the user's to deselect, so
 * they stay pinned. A spec's `mcpAuto` then adds every server the user can use
 * without being asked, unless the user turned it off or excluded that server; an
 * exclusion never removes a server the user selected. One accessibility lookup covers every list. When the
 * catalog cannot be resolved, every spec server stays pinned and the selection
 * is kept as sent, matching the picker narrowing's own fail-open behavior, and
 * `mcpAuto` adds nothing.
 */
export async function resolveEphemeralMCPServers({
  auto,
  toggles,
  getConnectedMCPServers,
  ...sources
}: EphemeralMCPServerSources): Promise<string[]> {
  const getAccessibleMCPServers = onceAccessible(sources.getAccessibleMCPServers);
  const servers = await resolveSelectedMCPServers({ ...sources, getAccessibleMCPServers });
  const selection = resolveAutoSelection(auto, toggles);
  if (selection == null || getConnectedMCPServers == null || !getAccessibleMCPServers) {
    return servers;
  }
  const { userId, role } = sources;
  const user = hasId(sources.user) ? sources.user : { id: userId, role };
  let accessible: Record<string, ParsedServerConfig>;
  try {
    accessible = await getAccessibleMCPServers(userId, role);
  } catch (error) {
    logger.warn('[MCP] Could not resolve accessible servers; adding no automatic servers', error);
    return servers;
  }
  const connected = await getConnectedMCPServers({
    user,
    selection,
    accessible: withoutExcluded(accessible ?? {}, toggles?.mcp_excluded),
  });
  return connected.length > 0 ? [...new Set([...servers, ...connected])] : servers;
}

async function resolveSelectedMCPServers({
  selected,
  specServers,
  ...lookup
}: EphemeralMCPServerSources): Promise<string[]> {
  const requested = Array.isArray(selected) ? selected : undefined;
  const spec = specServers ?? [];
  const candidates = [...new Set([...(requested ?? []), ...spec])];
  const classified = await classifyChatSelectableMCPServers(candidates, lookup);
  if (classified == null) {
    return [...new Set([...(requested ?? []), ...spec])];
  }
  const pinned = spec.filter((server) => !classified.has(server));
  const chosen = resolveSpecMcpServers(
    requested?.filter((server) => classified.has(server)),
    spec.filter((server) => classified.has(server)),
  );
  return [...new Set([...chosen, ...pinned])];
}

interface ToolOptionSources {
  ephemeralAgent?: Pick<TEphemeralAgent, 'run_in_background' | 'describe_intent'> | null;
  modelSpec?: Pick<TModelSpec, 'runInBackground' | 'describeIntent' | 'deferLoading'> | null;
}

/**
 * Per-tool options an ephemeral or model-spec agent carries in place of saved
 * `tool_options`: its background, intent and deferral selections, composed.
 */
export function synthesizeToggleToolOptions({
  ephemeralAgent,
  modelSpec,
}: ToolOptionSources): AgentToolOptions | undefined {
  const toolOptions = mergeSynthesizedToolOptions(
    synthesizeBackgroundToolOptions({ ephemeralAgent, modelSpec }),
    synthesizeIntentToolOptions({ ephemeralAgent, modelSpec }),
  );
  return mergeSynthesizedToolOptions(toolOptions, synthesizeDeferralToolOptions({ modelSpec }));
}
