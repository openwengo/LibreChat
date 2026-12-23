import { AsyncLocalStorage } from 'node:async_hooks';
import { digestMCPAuthorityValue } from '@librechat/data-schemas';
import type { ToolApprovalAuthKind } from 'librechat-data-provider';
import type { SubagentExecutionContext } from '@librechat/agents';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
const invocationKey: unique symbol = Symbol('toolApprovalInvocation');
const bindingKey: unique symbol = Symbol.for('librechat.toolApprovalBinding');
const nameKey: unique symbol = Symbol.for('librechat.toolApprovalName');
const identityKey: unique symbol = Symbol.for('librechat.toolApprovalIdentity');
const authKindKey: unique symbol = Symbol.for('librechat.toolApprovalAuthKind');
const reviewAuthorityKey: unique symbol = Symbol.for('librechat.toolReviewAuthority');
const effectKey: unique symbol = Symbol.for('librechat.toolEffect');
type BoundTool = {
  [bindingKey]?: string;
  [nameKey]?: string;
  [identityKey]?: string;
  [reviewAuthorityKey]?: string;
  [authKindKey]?: ToolApprovalAuthKind;
  [effectKey]?: ToolEffect;
};

/**
 * What a tool's server says a call does. A `write` changes things without destroying any; a
 * `critical` call is one the server wants a person to approve each time.
 */
export type ToolEffect = 'read' | 'write' | 'destructive' | 'critical';

/** The mark a server puts in a tool's `_meta` for Claude Code to ask before every call. */
const USER_INTERACTION_META = 'anthropic/requiresUserInteraction';

/** Object spreads retain the binding; JSON/provider payloads cannot expose it. */
export function bindToolApproval<T extends object>(
  tool: T,
  binding: string | undefined,
  name?: string,
  identity?: string,
  reviewAuthority?: string,
  authKind?: ToolApprovalAuthKind,
): T {
  if (binding != null) (tool as BoundTool)[bindingKey] = binding;
  if (name != null) (tool as BoundTool)[nameKey] = name;
  if (identity != null) (tool as BoundTool)[identityKey] = identity;
  if (reviewAuthority != null) (tool as BoundTool)[reviewAuthorityKey] = reviewAuthority;
  if (authKind != null) (tool as BoundTool)[authKindKey] = authKind;
  return tool;
}

/**
 * Reads what an MCP server publishes about a tool. Undefined when it says nothing, which the
 * MCP specification reads as destructive; kept apart so a caller can tell the two. The hints
 * relax a confirmation, so they count only when `trusted`; asking for one needs no trust.
 */
export function readToolEffect(
  { annotations, _meta }: Pick<Tool, 'annotations' | '_meta'>,
  trusted: boolean,
): ToolEffect | undefined {
  if (_meta?.[USER_INTERACTION_META] === true) return 'critical';
  if (!trusted) return undefined;
  if (annotations?.readOnlyHint === true) return 'read';
  if (annotations?.destructiveHint === false) return 'write';
  if (annotations?.destructiveHint === true || annotations?.readOnlyHint === false) {
    return 'destructive';
  }
  return undefined;
}

/** Carried like the binding above: kept by object spreads, never serialized to a provider. */
export function bindToolEffect<T extends object>(tool: T, effect: ToolEffect | undefined): T {
  if (effect != null) (tool as BoundTool)[effectKey] = effect;
  return tool;
}

export function getToolEffect(tool: object): ToolEffect | undefined {
  return (tool as BoundTool)[effectKey];
}

export function getToolApprovalAuthKind(tool: object): ToolApprovalAuthKind | undefined {
  return (tool as BoundTool)[authKindKey];
}

export function getToolApprovalBinding(tool: object): string | undefined {
  return (tool as BoundTool)[bindingKey];
}

export function getToolApprovalName(tool: object): string | undefined {
  return (tool as BoundTool)[nameKey];
}

export function bindToolApprovalIdentity<T extends object>(
  tool: T,
  upstreamName: string,
  parameters?: object,
  description?: string,
): T {
  (tool as BoundTool)[identityKey] = digestMCPAuthorityValue({
    upstreamName,
    parameters,
    description,
  });
  return tool;
}

export function getToolApprovalIdentity(tool: object): string | undefined {
  return (tool as BoundTool)[identityKey];
}

export function bindToolReviewAuthority<T extends object>(
  tool: T,
  authority: string | undefined,
): T {
  if (authority != null) (tool as BoundTool)[reviewAuthorityKey] = authority;
  return tool;
}

export function getToolReviewAuthority(tool: object): string | undefined {
  return (tool as BoundTool)[reviewAuthorityKey] ?? getToolApprovalBinding(tool);
}

export interface ToolApprovalInvocation {
  agentId?: string;
  toolCallId?: string;
  executionScope?: string;
  background?: boolean;
  /** Process-local ownership capability; never serialized. */
  ownership?: symbol;
}

export function bindToolApprovalInvocation<T extends object>(
  metadata: T,
  invocation: ToolApprovalInvocation,
): T {
  Object.assign(metadata, { [invocationKey]: invocation });
  return metadata;
}

export function getToolApprovalExecutionScope(
  context?: Pick<SubagentExecutionContext, 'ancestry'>,
): string | undefined {
  const ancestry = context?.ancestry;
  return ancestry?.length ? ancestry[ancestry.length - 1].subagentRunId : undefined;
}

export interface ToolApprovalExecution {
  validateExecution: (tool: { name: string }, invocation: ToolApprovalInvocation) => Promise<void>;
  validateTransport?: (
    serverName: string,
    oauthEpoch: string | null,
    invocation: ToolApprovalInvocation,
    checkStorage: boolean,
  ) => Promise<void>;
  noteDispatch?: (invocation: ToolApprovalInvocation) => void;
  finishDispatch?: (invocation: ToolApprovalInvocation) => void;
}

const executionContext = new AsyncLocalStorage<ToolApprovalExecution>();
const transportContext = new AsyncLocalStorage<{
  execution: ToolApprovalExecution;
  invocation: ToolApprovalInvocation;
}>();

type InvocationConfig = Parameters<typeof assertToolApprovalExecution>[1];
function getInvocation(config: InvocationConfig): ToolApprovalInvocation {
  const bound = (config?.metadata as { [invocationKey]?: ToolApprovalInvocation } | undefined)?.[
    invocationKey
  ];
  return {
    agentId:
      config?.metadata?.executingAgentId ??
      config?.metadata?.activeAgentId ??
      config?.metadata?.agentId,
    toolCallId: config?.toolCall?.id,
    executionScope: getToolApprovalExecutionScope(config?.metadata?.executionContext),
    background: config?.configurable?.__librechatBackgroundToolInvocation === true,
    ...(bound?.ownership ? { ownership: bound.ownership } : {}),
  };
}

export function withToolApprovalTransport<T>(
  config: InvocationConfig,
  invoke: () => T,
  invocation: ToolApprovalInvocation = getInvocation(config),
): T {
  const execution = executionContext.getStore();
  return execution ? transportContext.run({ execution, invocation }, invoke) : invoke();
}

/** The tool call a transport is being used for, when an approval session is running. */
export function getToolApprovalTransportCallId(): string | undefined {
  return transportContext.getStore()?.invocation.toolCallId;
}

/** Reconnect and SDK-internal retries cannot change the credential generation a call approved. */
export async function assertToolApprovalTransportEpoch(
  serverName: string,
  oauthEpoch: string | null,
  checkStorage = false,
): Promise<void> {
  const context = transportContext.getStore();
  await context?.execution.validateTransport?.(
    serverName,
    oauthEpoch,
    context.invocation,
    checkStorage,
  );
}

/** Async context keeps policy capabilities out of checkpoint, request and model data. */
export function withToolApprovalExecution<T>(execution: ToolApprovalExecution, invoke: () => T): T {
  return executionContext.run(execution, invoke);
}

export async function assertToolApprovalExecution(
  tool: { name: string },
  config?: {
    toolCall?: { id?: string };
    configurable?: { __librechatBackgroundToolInvocation?: boolean };
    metadata?: {
      executingAgentId?: string;
      activeAgentId?: string;
      agentId?: string;
      executionContext?: SubagentExecutionContext;
    };
  },
): Promise<ToolApprovalInvocation> {
  const execution = executionContext.getStore();
  const invocation = getInvocation(config);
  if (execution) await execution.validateExecution(tool, invocation);
  return invocation;
}

export function noteToolApprovalDispatch(invocation: ToolApprovalInvocation): void {
  executionContext.getStore()?.noteDispatch?.(invocation);
}

export function finishToolApprovalDispatch(invocation: ToolApprovalInvocation): void {
  executionContext.getStore()?.finishDispatch?.(invocation);
}
