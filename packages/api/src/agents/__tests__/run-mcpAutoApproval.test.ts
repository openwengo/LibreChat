import { z } from 'zod';
import { tool } from '@librechat/agents/langchain/tools';
import { HumanMessage } from '@librechat/agents/langchain/messages';
import { MCP_AUTO_DESTRUCTIVE_REASON } from 'librechat-data-provider';
import { Run, Providers, FakeChatModel, executeHooks } from '@librechat/agents';
import type { HookRegistry } from '@librechat/agents';
import { bindToolEffect } from '~/tools/approval';
import { createRun } from '~/agents/run';

/**
 * What a chat under a spec with `mcpAuto` does with a destructive tool, from `createRun`'s
 * hooks to the SDK's own pause. Only the SDK's `Run.create` is observed.
 */

jest.mock('@librechat/data-schemas', () => ({
  ...jest.requireActual('@librechat/data-schemas'),
  logger: { debug: jest.fn(), warn: jest.fn(), error: jest.fn(), info: jest.fn() },
}));

jest.mock('~/agents/checkpointer', () => ({
  getAgentCheckpointer: jest.fn().mockResolvedValue({}),
}));

type RunConfig = Record<string, unknown> & { hooks?: HookRegistry; humanInTheLoop?: unknown };

const DELETE = 'delete_file_mcp_drive';
const SEARCH = 'search_files_mcp_drive';
const AUTO_ID = 'openAI__gpt-4o';
const mcpAuto = { destructive: 'chat' as const };

const agent = (overrides: Record<string, unknown> = {}) => ({
  id: AUTO_ID,
  mcp_auto: true,
  provider: 'openAI',
  endpoint: 'openAI',
  model: 'gpt-4o',
  tools: [] as string[],
  model_parameters: { model: 'gpt-4o' },
  maxContextTokens: 100_000,
  toolContextMap: {},
  toolDefinitions: [
    bindToolEffect({ name: SEARCH, toolType: 'mcp' }, 'read'),
    bindToolEffect({ name: DELETE, toolType: 'mcp' }, 'destructive'),
  ],
  ...overrides,
});

/** Runs one scripted deletion through the SDK under the hooks and pause switch a run was given. */
async function execute(config: RunConfig) {
  let executions = 0;
  const llmConfig = {
    provider: Providers.OPENAI,
    model: 'gpt-4o-mini',
    apiKey: 'test-placeholder',
    streaming: true,
    streamUsage: false,
  };
  const run = await Run.create({
    runId: 'run-auto',
    graphConfig: {
      type: 'standard',
      llmConfig,
      agents: [
        {
          agentId: AUTO_ID,
          provider: Providers.OPENAI,
          endpoint: Providers.OPENAI,
          clientOptions: llmConfig,
          instructions: 'Delete the file.',
          tools: [
            tool(
              async () => {
                executions++;
                return 'deleted';
              },
              { name: DELETE, description: 'Deletes', schema: z.object({ id: z.string() }) },
            ),
          ],
        },
      ],
    },
    returnContent: true,
    tokenCounter: (text) => String(text ?? '').length,
    indexTokenCountMap: {},
    humanInTheLoop: config.humanInTheLoop as never,
    hooks: config.hooks,
  });
  if (!run.Graph) {
    throw new Error('The test run did not initialize its graph.');
  }
  run.Graph.overrideModel = new FakeChatModel({
    responses: ['Deleting.'],
    toolCalls: [{ name: DELETE, args: { id: '1' }, id: 'call-1', type: 'tool_call' }],
  });
  const stream = {
    configurable: { thread_id: 'convo-1' },
    streamMode: 'values' as const,
    version: 'v2' as const,
  };
  await run.processStream({ messages: [new HumanMessage('delete it')] }, stream);
  return {
    executions,
    interrupt: run.getInterrupt()?.payload,
    output: JSON.stringify((run.getRunMessages() ?? []).map((message) => message.content)),
  };
}

describe('a run under a spec with `mcpAuto`', () => {
  let create: jest.SpyInstance;

  const build = async (
    toolApproval: Record<string, unknown> | undefined,
    options: Record<string, unknown> = {},
    built = agent(),
  ): Promise<RunConfig> => {
    create.mockClear();
    await createRun({
      agents: [built] as never,
      signal: new AbortController().signal,
      streaming: true,
      streamUsage: true,
      hitlCapable: true,
      appConfig: { endpoints: { agents: { toolApproval } } },
      ...options,
    } as never);
    return create.mock.calls[0][0] as RunConfig;
  };

  const decide = async ({ hooks }: RunConfig, toolName: string, executingAgentId = AUTO_ID) =>
    hooks == null
      ? undefined
      : executeHooks({
          registry: hooks,
          input: {
            hook_event_name: 'PreToolUse',
            runId: 'run-1',
            toolName,
            toolInput: {},
            toolUseId: 'call-1',
            executingAgentId,
          },
          matchQuery: toolName,
        });

  beforeEach(() => {
    create = jest
      .spyOn(Run, 'create')
      .mockResolvedValue({ processStream: jest.fn().mockResolvedValue(undefined) } as never);
  });
  afterEach(() => jest.restoreAllMocks());

  it('can pause without the endpoint enabling approval, and only for the destructive tool', async () => {
    const config = await build({ mcpAuto });
    expect(config.humanInTheLoop).toEqual(expect.objectContaining({ enabled: true }));
    expect(await decide(config, DELETE)).toMatchObject({
      decision: 'ask',
      reason: MCP_AUTO_DESTRUCTIVE_REASON,
    });
    expect((await decide(config, SEARCH))?.decision).not.toBe('ask');
  });

  it('lets a tool the conversation remembers through', async () => {
    const config = await build({ mcpAuto }, { toolApprovalAllows: [DELETE] });
    expect((await decide(config, DELETE))?.decision).toBe('allow');
  });

  it.each([
    ['a saved agent', { mcpAuto }, agent({ id: 'agent_1' })],
    ['auto mode switched off', { mcpAuto }, agent({ mcp_auto: undefined })],
    ['no confirmations configured', undefined, agent()],
    ['approval switched off', { enabled: false, mcpAuto }, agent()],
  ])('never pauses with %s', async (_name, toolApproval, built) => {
    const config = await build(toolApproval, {}, built);
    expect(config.humanInTheLoop).toBeUndefined();
    expect((await decide(config, DELETE, built.id))?.decision ?? 'allow').toBe('allow');
  });

  it('stops the model call before the tool runs', async () => {
    const config = await build({ mcpAuto });
    create.mockRestore();
    const { executions, interrupt } = await execute(config);
    expect(executions).toBe(0);
    expect(interrupt).toMatchObject({
      type: 'tool_approval',
      action_requests: [{ name: DELETE, description: MCP_AUTO_DESTRUCTIVE_REASON }],
    });
  });

  it('refuses the call in a run nobody can answer', async () => {
    const config = await build({ mcpAuto }, { hitlCapable: false });
    expect(config.humanInTheLoop).toBeUndefined();
    create.mockRestore();
    const { executions, interrupt, output } = await execute(config);
    expect(executions).toBe(0);
    expect(interrupt).toBeUndefined();
    expect(output).toContain('Blocked');
  });
});
