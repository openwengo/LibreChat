import {
  MCP_AUTO_LISTED_REASON,
  toolApprovalPolicySchema,
  MCP_AUTO_DESTRUCTIVE_REASON,
} from 'librechat-data-provider';
import type { Agents, TToolApprovalPolicy } from 'librechat-data-provider';
import type { MCPAutoApproval, MCPAutoApprovalAgent } from './auto';
import type { ToolEffect } from '~/tools/approval';
import { collectToolApprovalAllows, markToolApprovalAllowAlways } from './allow';
import { registerToolApprovalHook, clearToolApprovalHooks } from './hooks';
import { markMCPAutoApprovals, resolveMCPAutoApproval } from './auto';
import { buildToolApprovalPayload } from './__fixtures__/approval';
import { isToolApprovalPauseCapable } from './policy';
import { bindToolEffect } from '~/tools/approval';
import { canAgentGraphPause } from './admission';

const READ = 'search_files_mcp_google';
const WRITE = 'create_doc_mcp_google';
const DELETE = 'delete_file_mcp_google';
const SEND = 'send_message_mcp_google';
const UNHINTED = 'kubectl_mcp_kubectl';

const AUTO_ID = 'anthropic__claude-sonnet-5-5';

const tool = (name: string, effect?: ToolEffect) => bindToolEffect({ name }, effect);

const autoAgent = (overrides: Partial<MCPAutoApprovalAgent> = {}): MCPAutoApprovalAgent => ({
  id: AUTO_ID,
  mcp_auto: true,
  toolDefinitions: [
    tool(READ, 'read'),
    tool(WRITE, 'write'),
    tool(DELETE, 'destructive'),
    tool(SEND, 'destructive'),
    tool(UNHINTED),
    tool('web_search'),
  ],
  ...overrides,
});

const policyWith = (
  mcpAuto: NonNullable<TToolApprovalPolicy>['mcpAuto'],
  rest: Partial<NonNullable<TToolApprovalPolicy>> = {},
): TToolApprovalPolicy => toolApprovalPolicySchema.parse({ ...rest, mcpAuto });

const CHAT = policyWith({ destructive: 'chat', ask: ['mcp:google:send_*'] });

async function decide(
  auto: MCPAutoApproval,
  toolName: string,
  { allows, agentId = AUTO_ID }: { allows?: string[]; agentId?: string } = {},
) {
  const [entry] = auto.hooks(allows);
  if (entry == null) {
    return undefined;
  }
  const result = await entry.hook(
    {
      hook_event_name: 'PreToolUse',
      runId: 'run',
      toolName,
      toolInput: {},
      toolUseId: 'call',
      executingAgentId: agentId,
    } as Parameters<typeof entry.hook>[0],
    new AbortController().signal,
  );
  return result.decision === 'ask' ? result.reason : result.decision;
}

describe('resolveMCPAutoApproval', () => {
  it('asks about destructive and listed tools and lets reads and writes through', async () => {
    const auto = resolveMCPAutoApproval({ policy: CHAT, agents: [autoAgent()] });
    expect(await decide(auto, READ)).toBeUndefined();
    expect(await decide(auto, WRITE)).toBeUndefined();
    expect(await decide(auto, 'web_search')).toBeUndefined();
    expect(await decide(auto, DELETE)).toBe(MCP_AUTO_DESTRUCTIVE_REASON);
    expect(await decide(auto, SEND)).toBe(MCP_AUTO_LISTED_REASON);
  });

  it('treats a tool without hints as destructive, also one the run did not hold at first', async () => {
    const auto = resolveMCPAutoApproval({ policy: CHAT, agents: [autoAgent()] });
    expect(await decide(auto, UNHINTED)).toBe(MCP_AUTO_DESTRUCTIVE_REASON);
    expect(await decide(auto, 'late_mcp_other')).toBe(MCP_AUTO_DESTRUCTIVE_REASON);
    expect(await decide(auto, 'late_builtin')).toBeUndefined();
  });

  it('stops asking about a remembered tool, but never about a listed one', async () => {
    const auto = resolveMCPAutoApproval({ policy: CHAT, agents: [autoAgent()] });
    expect(await decide(auto, DELETE, { allows: [DELETE, SEND] })).toBeUndefined();
    expect(await decide(auto, SEND, { allows: [DELETE, SEND] })).toBe(MCP_AUTO_LISTED_REASON);
    expect(auto.remembers(DELETE)).toBe(true);
    expect(auto.remembers(SEND)).toBe(false);
    expect(auto.remembers(READ)).toBe(false);
  });

  it('asks every time under `ask`, and only for the list by default', async () => {
    const every = resolveMCPAutoApproval({
      policy: policyWith({ destructive: 'ask' }),
      agents: [autoAgent()],
    });
    expect(await decide(every, DELETE, { allows: [DELETE] })).toBe(MCP_AUTO_LISTED_REASON);
    expect(every.remembers(DELETE)).toBe(false);

    const listed = resolveMCPAutoApproval({
      policy: policyWith({ ask: [SEND] }),
      agents: [autoAgent()],
    });
    expect(await decide(listed, DELETE)).toBeUndefined();
    expect(await decide(listed, SEND)).toBe(MCP_AUTO_LISTED_REASON);
  });

  it('asks every time about a tool its server marks, unless `allow` lists it', async () => {
    const agents = [autoAgent({ toolDefinitions: [tool(SEND, 'critical'), tool(DELETE)] })];
    const marked = resolveMCPAutoApproval({ policy: policyWith({}), agents });
    expect(await decide(marked, SEND, { allows: [SEND] })).toBe(MCP_AUTO_LISTED_REASON);
    expect(await decide(marked, DELETE)).toBeUndefined();
    expect(marked.remembers(SEND)).toBe(false);

    const exempt = resolveMCPAutoApproval({ policy: policyWith({ allow: [SEND] }), agents });
    expect(await decide(exempt, SEND)).toBeUndefined();
  });

  it('exempts tools under `allow`, unless `ask` lists them too', async () => {
    const auto = resolveMCPAutoApproval({
      policy: policyWith({
        destructive: 'chat',
        ask: [SEND],
        allow: ['mcp:kubectl:*', 'mcp:google:*'],
      }),
      agents: [autoAgent()],
    });
    expect(await decide(auto, UNHINTED)).toBeUndefined();
    expect(await decide(auto, DELETE)).toBeUndefined();
    expect(await decide(auto, SEND)).toBe(MCP_AUTO_LISTED_REASON);
  });

  it('applies a list entry written for another spelling of the tool', async () => {
    const auto = resolveMCPAutoApproval({
      policy: policyWith({ ask: ['google_send_message_mcp_google'] }),
      agents: [
        autoAgent({
          mcpToolAliases: [{ name: SEND, aliasName: 'google_send_message_mcp_google' }],
        }),
      ],
    });
    expect(await decide(auto, SEND)).toBe(MCP_AUTO_LISTED_REASON);
  });

  it('leaves saved agents and the other agents of the run alone, and covers a self-spawned child', async () => {
    const auto = resolveMCPAutoApproval({
      policy: CHAT,
      agents: [
        autoAgent(),
        autoAgent({ id: 'agent_saved' }),
        { id: 'openAI__gpt', mcp_auto: false },
      ],
    });
    expect(await decide(auto, DELETE, { agentId: 'agent_saved' })).toBeUndefined();
    expect(await decide(auto, DELETE, { agentId: 'openAI__gpt' })).toBeUndefined();
    expect(await decide(auto, DELETE, { agentId: `${AUTO_ID}_child` })).toBe(
      MCP_AUTO_DESTRUCTIVE_REASON,
    );
  });

  it.each([
    ['no policy', undefined, [autoAgent()]],
    ['no `mcpAuto` block', { enabled: true }, [autoAgent()]],
    ['approval switched off', { ...CHAT, enabled: false }, [autoAgent()]],
    ['nothing to ask about', policyWith({}), [autoAgent()]],
    ['auto mode off for the chat', CHAT, [autoAgent({ mcp_auto: undefined })]],
    ['a saved agent', CHAT, [autoAgent({ id: 'agent_saved' })]],
    [
      'only tools that never ask',
      CHAT,
      [autoAgent({ toolDefinitions: [tool(READ, 'read'), tool('web_search')] })],
    ],
  ] as [string, TToolApprovalPolicy, MCPAutoApprovalAgent[]][])(
    'changes nothing with %s',
    (_name, policy, agents) => {
      const auto = resolveMCPAutoApproval({ policy, agents });
      expect(auto.policy).toBe(policy);
      expect(auto.hooks()).toEqual([]);
      expect(auto.admissionHooks()).toEqual([]);
      expect(auto.asksEveryUse([DELETE])).toBe(false);
      expect(auto.remembers(DELETE)).toBe(false);
    },
  );

  it('enables approval for these tools alone where the endpoint did not', () => {
    const { policy } = resolveMCPAutoApproval({
      policy: policyWith(CHAT?.mcpAuto, { ask: ['*'], mode: 'default', allowAlwaysMaxTools: 5 }),
      agents: [autoAgent()],
    });
    expect(policy).toEqual({
      mcpAuto: CHAT?.mcpAuto,
      enabled: true,
      mode: 'bypass',
      allowAlways: true,
      allowAlwaysMaxTools: 5,
    });
    expect(isToolApprovalPauseCapable(policy, false, [READ, WRITE])).toBe(false);
  });

  it('keeps an enabled policy, whose `allowAlways` then decides about remembering', async () => {
    const enabled = { ...CHAT, enabled: true };
    const auto = resolveMCPAutoApproval({ policy: enabled, agents: [autoAgent()] });
    expect(auto.policy).toBe(enabled);
    expect(auto.remembers(DELETE)).toBe(false);
    expect(await decide(auto, DELETE, { allows: [DELETE] })).toBe(MCP_AUTO_DESTRUCTIVE_REASON);
  });

  it('tells admission which tools can still pause the run', () => {
    const canPause = (agent: MCPAutoApprovalAgent, allows: string[] = []) => {
      const auto = resolveMCPAutoApproval({ policy: CHAT, agents: [agent] });
      return canAgentGraphPause({
        policy: auto.policy,
        agents: [agent] as never,
        resolvedProgrammaticHooks: auto.admissionHooks(allows),
        toolApprovalAllows: allows,
      });
    };
    const only = (...toolDefinitions: MCPAutoApprovalAgent['toolDefinitions'] & object) =>
      autoAgent({ toolDefinitions });
    expect(canPause(autoAgent())).toBe(true);
    expect(canPause(only(tool(READ, 'read'), tool(WRITE, 'write')))).toBe(false);
    expect(canPause(only(tool(READ, 'read'), tool(DELETE, 'destructive')))).toBe(true);
    expect(canPause(only(tool(READ, 'read'), tool(DELETE, 'destructive')), [DELETE])).toBe(false);
    expect(canPause(only(tool(SEND, 'destructive')), [SEND])).toBe(true);
  });
});

describe('approving under `chat`', () => {
  const auto = resolveMCPAutoApproval({ policy: CHAT, agents: [autoAgent()] });
  const payloadFor = (...names: string[]) =>
    buildToolApprovalPayload(
      names.map((name, index) => ({ name, arguments: {}, tool_call_id: `call-${index}` })),
    );
  const mark = (
    names: string[],
    { stored, resolved = auto }: { stored?: string[]; resolved?: MCPAutoApproval } = {},
  ) =>
    markMCPAutoApprovals(
      markToolApprovalAllowAlways(payloadFor(...names), {
        policy: resolved.policy,
        storedTools: stored,
        asksEveryUse: resolved.asksEveryUse,
      }),
      resolved,
    ) as Agents.ToolApprovalInterruptPayload;
  const scopes = (payload: Agents.ToolApprovalInterruptPayload) =>
    payload.review_configs.map((config) => config.remember_scope);
  const store = (
    payload: Agents.ToolApprovalInterruptPayload,
    decisions: Agents.ToolApprovalResolution['decision'][],
    remembers: MCPAutoApproval['remembers'] | undefined = auto.remembers,
  ) =>
    collectToolApprovalAllows(
      payload,
      decisions.map((decision, index) => ({ tool_call_id: `call-${index}`, decision })) as never,
      auto.policy,
      [],
      remembers,
    );

  it('says so on the card of a destructive tool, in place of the "Always allow" choice', () => {
    const payload = mark([DELETE, SEND, READ]);
    expect(scopes(payload)).toEqual(['chat', undefined, undefined]);
    expect(payload.review_configs.map((config) => config.allow_always)).toEqual([
      undefined,
      undefined,
      true,
    ]);
  });

  it('promises nothing about a tool a custom hook asks about anyway', () => {
    registerToolApprovalHook(() => async () => ({ decision: 'ask' }), { matcher: DELETE });
    expect(scopes(mark([DELETE, UNHINTED]))).toEqual([undefined, 'chat']);
    clearToolApprovalHooks();
  });

  it('promises no more tools than the conversation keeps', () => {
    const capped = resolveMCPAutoApproval({
      policy: policyWith({ destructive: 'chat' }, { allowAlwaysMaxTools: 1 }),
      agents: [autoAgent()],
    });
    expect(scopes(mark([DELETE, UNHINTED], { resolved: capped }))).toEqual(['chat', undefined]);
    expect(scopes(mark([DELETE], { stored: ['other_mcp_x'], resolved: capped }))).toEqual([
      undefined,
    ]);
    expect(scopes(mark([DELETE], { stored: [DELETE], resolved: capped }))).toEqual(['chat']);
  });

  it('leaves another kind of interrupt as it is', () => {
    const question = { type: 'ask_user_question' } as never;
    expect(markMCPAutoApprovals(question, auto)).toBe(question);
  });

  it('remembers a plain approval, and nothing that was refused or not described', () => {
    expect(store(mark([DELETE, SEND]), ['approve', 'approve'])).toEqual([DELETE]);
    expect(store(mark([DELETE]), ['reject'])).toEqual([]);
    expect(store(mark([DELETE, DELETE]), ['approve', 'reject'])).toEqual([]);
    expect(store(payloadFor(DELETE), ['approve'])).toEqual([]);
  });

  it('remembers nothing once the config no longer says so', () => {
    expect(store(mark([DELETE]), ['approve'], () => false)).toEqual([]);
  });
});
