/**
 * @fileoverview Confirmations for chats under a model spec with `mcpAuto`.
 *
 * Such a spec brings in every server the user is connected to, so its chat holds tools the
 * user never picked. `endpoints.agents.toolApproval.mcpAuto` says which of them stop for a
 * confirmation: the ones it lists or their server marks on every call, and the destructive ones
 * once per tool in a conversation or on every call. Only the agent built for the spec is held to it: a saved
 * agent in the same run, such as one of the spec's subagents, works as it does elsewhere.
 *
 * Approving a destructive tool under `chat` is what remembers it, without a second choice on
 * the card. It is stored with the tools "Always allow" remembers for the conversation.
 *
 * @module packages/api/src/agents/hitl/auto
 */

import {
  Constants,
  isEphemeralAgentId,
  MCP_AUTO_LISTED_REASON,
  MCP_AUTO_DESTRUCTIVE_REASON,
} from 'librechat-data-provider';
import type { Agents, TMCPAutoApproval, TToolApprovalPolicy } from 'librechat-data-provider';
import type { LCTool, LCToolRegistry } from '@librechat/agents';
import type { ResolvedToolApprovalHook, ToolApprovalHook } from './hooks';
import type { MCPToolAlias } from '~/tools/classification';
import type { ToolEffect } from '~/tools/approval';
import {
  getToolAllowAlwaysMaxTools,
  getEquivalentToolNames,
  isToolAllowAlwaysEnabled,
} from './allow';
import { matchesToolApprovalPatterns } from './policy';
import { getToolEffect } from '~/tools/approval';
import { exactToolMatcher } from './byom';

/** `ask`: before every call. `chat`: until approved once in the conversation. */
type Gate = 'ask' | 'chat';

export interface MCPAutoApprovalAgent {
  id?: string;
  mcp_auto?: boolean;
  toolDefinitions?: readonly LCTool[];
  toolRegistry?: LCToolRegistry;
  mcpToolAliases?: readonly MCPToolAlias[];
}

export interface MCPAutoApproval {
  /**
   * The policy to run with in place of the endpoint's. The same object when nothing here
   * asks; otherwise an endpoint that did not enable approval gets one that lets every other
   * tool through.
   */
  policy: TToolApprovalPolicy | undefined;
  /** The hook a run registers. `allows` are the tools its conversation remembers. */
  hooks: (allows?: readonly string[]) => ResolvedToolApprovalHook[];
  /** The same, naming the tools it can still ask about, for deciding whether a run can pause. */
  admissionHooks: (allows?: readonly string[]) => ResolvedToolApprovalHook[];
  /** Whether any of these spellings of one tool is asked about on every call. */
  asksEveryUse: (toolNames: readonly string[]) => boolean;
  /** Whether approving this tool once answers for the rest of the conversation. */
  remembers: (toolName: string) => boolean;
}

const isMCPToolName = (name: string): boolean => name.includes(Constants.mcp_delimiter);

function gateTool(
  names: readonly string[],
  effect: ToolEffect | undefined,
  { destructive = 'allow', ask, allow }: TMCPAutoApproval,
): Gate | undefined {
  if (names.some((name) => matchesToolApprovalPatterns(ask, name))) {
    return 'ask';
  }
  if (names.some((name) => matchesToolApprovalPatterns(allow, name, true))) {
    return undefined;
  }
  if (effect === 'critical') {
    return 'ask';
  }
  if (destructive === 'allow' || effect === 'read' || effect === 'write') {
    return undefined;
  }
  return destructive;
}

/** Every MCP tool the agents hold, keyed by the name the model calls it by. */
function collectGates(
  agents: readonly MCPAutoApprovalAgent[],
  rules: TMCPAutoApproval,
): Map<string, Gate | undefined> {
  const gates = new Map<string, Gate | undefined>();
  for (const { toolDefinitions = [], toolRegistry, mcpToolAliases } of agents) {
    for (const tool of [...(toolRegistry?.values() ?? []), ...toolDefinitions]) {
      if (gates.has(tool.name) || !isMCPToolName(tool.name)) {
        continue;
      }
      const names = getEquivalentToolNames(tool.name, mcpToolAliases);
      gates.set(tool.name, gateTool(names, getToolEffect(tool), rules));
    }
  }
  return gates;
}

function enable(policy: NonNullable<TToolApprovalPolicy>): NonNullable<TToolApprovalPolicy> {
  if (policy.enabled === true) {
    return policy;
  }
  const { mcpAuto, allowAlwaysMaxTools, allowAlwaysMaxToolNameLength } = policy;
  return {
    mcpAuto,
    enabled: true,
    mode: 'bypass',
    allowAlways: true,
    ...(allowAlwaysMaxTools != null && { allowAlwaysMaxTools }),
    ...(allowAlwaysMaxToolNameLength != null && { allowAlwaysMaxToolNameLength }),
  };
}

const NO_HOOKS: ResolvedToolApprovalHook[] = [];

/**
 * Resolves the confirmations of one run. Every step of a turn reads this one result (the
 * run's hooks, whether it can pause, the card's wording, what a resume stores), so a card
 * never promises something the next call does not do.
 */
export function resolveMCPAutoApproval({
  policy,
  agents,
}: {
  /** `endpoints.agents.toolApproval`. */
  policy: TToolApprovalPolicy | undefined;
  agents: readonly (MCPAutoApprovalAgent | null | undefined)[];
}): MCPAutoApproval {
  const rules = policy?.mcpAuto;
  const auto = agents.filter(
    (agent): agent is MCPAutoApprovalAgent & { id: string } =>
      agent?.mcp_auto === true && typeof agent.id === 'string' && isEphemeralAgentId(agent.id),
  );
  const gates = rules == null || policy?.enabled === false ? undefined : collectGates(auto, rules);
  if (policy == null || rules == null || ![...(gates?.values() ?? [])].some(Boolean)) {
    return {
      policy,
      hooks: () => NO_HOOKS,
      admissionHooks: () => NO_HOOKS,
      asksEveryUse: () => false,
      remembers: () => false,
    };
  }

  const held = gates ?? new Map<string, Gate | undefined>();
  const active = enable(policy);
  const aliases = auto.flatMap((agent) => agent.mcpToolAliases ?? []);
  const ids = new Set(auto.map((agent) => agent.id));
  const others = new Set(agents.flatMap((agent) => (agent?.id != null ? [agent.id] : [])));
  ids.forEach((id) => others.delete(id));

  /** A tool the agents did not hold when the run was built is judged as one without hints. */
  const gateOf = (name: string): Gate | undefined => {
    if (held.has(name)) {
      return held.get(name);
    }
    return isMCPToolName(name)
      ? gateTool(getEquivalentToolNames(name, aliases), undefined, rules)
      : undefined;
  };
  /**
   * Saved agents and the run's other agents are left alone. A call by any other id counts as
   * the spec's: a child it spawns of itself runs under an id of its own.
   */
  const covers = (id: string | undefined): boolean =>
    id == null || (isEphemeralAgentId(id) && !others.has(id));
  const remembered = (allows: readonly string[]): Set<string> =>
    new Set(
      isToolAllowAlwaysEnabled(active)
        ? allows
            .slice(0, getToolAllowAlwaysMaxTools(active))
            .flatMap((name) => getEquivalentToolNames(name, aliases))
        : [],
    );

  const buildHook = (allows: readonly string[]): ToolApprovalHook => {
    const known = remembered(allows);
    return async ({ toolName, executingAgentId }) => {
      const gate = covers(executingAgentId) ? gateOf(toolName) : undefined;
      if (gate == null || (gate === 'chat' && known.has(toolName))) {
        return {};
      }
      return {
        decision: 'ask',
        reason: gate === 'ask' ? MCP_AUTO_LISTED_REASON : MCP_AUTO_DESTRUCTIVE_REASON,
      };
    };
  };

  return {
    policy: active,
    hooks: (allows = []) => [{ hook: buildHook(allows) }],
    admissionHooks: (allows = []) => {
      const known = remembered(allows);
      const toolNames = [...held].flatMap(([name, gate]) =>
        gate === 'ask' || (gate === 'chat' && !known.has(name)) ? [name] : [],
      );
      if (toolNames.length === 0) {
        return NO_HOOKS;
      }
      const matcher = exactToolMatcher(new Set(toolNames));
      return [{ hook: buildHook(allows), matcher, agentIds: ids, toolNames }];
    },
    asksEveryUse: (names) => names.some((name) => gateOf(name) === 'ask'),
    remembers: (name) => isToolAllowAlwaysEnabled(active) && gateOf(name) === 'chat',
  };
}

/**
 * Turns the "Always allow" offer on a destructive tool into the card's own meaning: approving
 * is what remembers it. Starting from the offer keeps its conditions, such as a custom hook
 * that asks about the tool anyway or a conversation that remembers no more tools.
 */
export function markMCPAutoApprovals(
  payload: Agents.HumanInterruptPayload,
  auto: MCPAutoApproval,
): Agents.HumanInterruptPayload {
  if (payload.type !== 'tool_approval') {
    return payload;
  }
  const names = new Map(
    payload.action_requests.map(({ tool_call_id, name }) => [tool_call_id, name]),
  );
  return {
    ...payload,
    review_configs: payload.review_configs.map((config) => {
      const name = names.get(config.tool_call_id);
      return config.allow_always === true && name != null && auto.remembers(name)
        ? {
            ...config,
            allow_always: undefined,
            remember_scope: 'chat' as const,
            remember_unavailable: undefined,
          }
        : config;
    }),
  };
}
