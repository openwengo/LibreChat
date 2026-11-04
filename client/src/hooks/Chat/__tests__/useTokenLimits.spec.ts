import { renderHook } from '@testing-library/react';
import type { TConversation } from 'librechat-data-provider';
import useTokenLimits from '../useTokenLimits';

const mockAgent: { current: Record<string, unknown> | undefined } = { current: undefined };
const mockEndpointsConfig: { current: Record<string, unknown> } = { current: {} };

jest.mock('~/data-provider', () => ({
  useGetStartupConfig: () => ({ data: undefined }),
  useTokenConfigQuery: () => ({
    data: { 'wengoagent-prod': { 'claude-code-librechat': { context: 100000 } } },
  }),
  useGetAgentByIdQuery: () => ({ data: mockAgent.current }),
  useGetEndpointsQuery: () => ({ data: mockEndpointsConfig.current }),
}));

const conversation = {
  conversationId: 'convo-1',
  endpoint: 'agents',
  agent_id: 'agent-images',
} as TConversation;

const declaring = (value: number) => ({
  'wengoagent-prod': {
    customParams: { paramDefinitions: [{ key: 'maxContextTokens', default: value }] },
  },
});

describe('useTokenLimits', () => {
  beforeEach(() => {
    mockAgent.current = {
      id: 'agent-images',
      provider: 'wengoagent-prod',
      model: 'claude-code-librechat',
      model_parameters: { temperature: 0.25 },
    };
    mockEndpointsConfig.current = {};
  });

  it("budgets an agent that sets no window with its endpoint's default", () => {
    mockEndpointsConfig.current = declaring(1000000);

    const { result } = renderHook(() => useTokenLimits(conversation));

    expect(result.current.maxContextTokens).toBe(1000000);
  });

  it("keeps the agent's own window over the endpoint default", () => {
    mockEndpointsConfig.current = declaring(1000000);
    mockAgent.current = {
      ...mockAgent.current,
      model_parameters: { maxContextTokens: 50000 },
    };

    const { result } = renderHook(() => useTokenLimits(conversation));

    expect(result.current.maxContextTokens).toBe(50000);
  });

  it('falls back to the token config without an endpoint default', () => {
    const { result } = renderHook(() => useTokenLimits(conversation));

    expect(result.current.maxContextTokens).toBe(100000);
  });
});
