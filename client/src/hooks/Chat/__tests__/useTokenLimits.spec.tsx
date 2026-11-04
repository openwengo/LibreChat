import { renderHook } from '@testing-library/react';
import type { TEndpointsConfig, Agent, TConversation } from 'librechat-data-provider';
import useTokenLimits from '../useTokenLimits';

let mockAgent: Partial<Agent> | undefined;
let mockEndpoints: TEndpointsConfig;
const mockTokenQuery = jest.fn();
jest.mock('~/data-provider', () => ({
  useGetAgentByIdQuery: () => ({ data: mockAgent }),
  useGetEndpointsQuery: () => ({ data: mockEndpoints }),
  useTokenConfigQuery: (...args: unknown[]) => mockTokenQuery(...args),
}));
jest.mock('~/Providers/ChatSettingsContext', () => ({
  useChatSettings: () => ({ config: {} }),
}));

beforeEach(() => {
  mockAgent = undefined;
  mockEndpoints = { google: { order: 0 }, ollama: { order: 1 } };
  mockTokenQuery.mockImplementation((_options, endpoint) => ({
    data: { [endpoint]: { selected: { context: 4096 } } },
  }));
});
it.each([
  ['vertexai', 'vertexai'],
  ['Ollama', 'ollama'],
])('requests %s under the %s pricing identity', (provider, catalog) => {
  mockAgent = { id: 'agent_selected', provider, model: 'selected' };
  const { result } = renderHook(() =>
    useTokenLimits({ endpoint: 'agents', agent_id: 'agent_selected' } as TConversation),
  );
  expect(mockTokenQuery).toHaveBeenCalledWith({ enabled: true }, catalog);
  expect(result.current).toMatchObject({
    endpoint: catalog,
    model: 'selected',
    maxContextTokens: 4096,
  });
});
it('preserves an exact configured name ahead of a native alias', () => {
  mockAgent = { id: 'agent_selected', provider: 'vertexai', model: 'selected' };
  mockEndpoints = { vertexai: { order: 0, type: 'custom' } } as TEndpointsConfig;
  renderHook(() =>
    useTokenLimits({ endpoint: 'agents', agent_id: 'agent_selected' } as TConversation),
  );
  expect(mockTokenQuery).toHaveBeenCalledWith({ enabled: true }, 'vertexai');
});

describe("an endpoint's declared default window", () => {
  const conversation = { endpoint: 'agents', agent_id: 'agent-images' } as TConversation;
  const declaring = (value?: number) =>
    ({
      'wengoagent-prod': {
        order: 2,
        type: 'custom',
        ...(value != null && {
          customParams: { paramDefinitions: [{ key: 'maxContextTokens', default: value }] },
        }),
      },
    }) as unknown as TEndpointsConfig;

  beforeEach(() => {
    mockAgent = {
      id: 'agent-images',
      provider: 'wengoagent-prod',
      model: 'claude-code-librechat',
      model_parameters: { temperature: 0.25 },
    } as Partial<Agent>;
    mockTokenQuery.mockImplementation((_options, endpoint) => ({
      data: { [endpoint]: { 'claude-code-librechat': { context: 100000 } } },
    }));
  });

  it("budgets an agent that sets no window with its endpoint's default", () => {
    mockEndpoints = declaring(1000000);
    const { result } = renderHook(() => useTokenLimits(conversation));
    expect(result.current.maxContextTokens).toBe(1000000);
  });

  it("keeps the agent's own window over the endpoint default", () => {
    mockEndpoints = declaring(1000000);
    mockAgent = { ...mockAgent, model_parameters: { maxContextTokens: 50000 } } as Partial<Agent>;
    const { result } = renderHook(() => useTokenLimits(conversation));
    expect(result.current.maxContextTokens).toBe(50000);
  });

  it('falls back to the token config without an endpoint default', () => {
    mockEndpoints = declaring();
    const { result } = renderHook(() => useTokenLimits(conversation));
    expect(result.current.maxContextTokens).toBe(100000);
  });
});
