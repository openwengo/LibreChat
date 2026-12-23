const mockLoadPrimaryAgent = jest.fn();
const mockGetAgent = jest.fn();
const mockGetMCPServerTools = jest.fn();
const mockGetAccessibleMCPServers = jest.fn();
const mockGetConnectedMCPServers = jest.fn();

jest.mock('@librechat/data-schemas', () => ({
  logger: { debug: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

jest.mock('@librechat/api', () => ({
  loadPrimaryAgent: (...args) => mockLoadPrimaryAgent(...args),
}));

jest.mock('~/server/services/Config', () => ({ getMCPServerTools: mockGetMCPServerTools }));

jest.mock('~/server/services/MCP', () => ({
  getAccessibleMCPServers: mockGetAccessibleMCPServers,
  getConnectedMCPServers: mockGetConnectedMCPServers,
}));

jest.mock('~/models', () => ({ getAgentWithVersionCount: mockGetAgent }));

const { Constants, EModelEndpoint } = require('librechat-data-provider');
const { buildOptions } = require('./build');

describe('buildOptions', () => {
  beforeEach(() => {
    mockLoadPrimaryAgent.mockReset().mockResolvedValue({ id: Constants.EPHEMERAL_AGENT_ID });
  });

  it("gives the request's agent loader the resolver behind a spec's mcpAuto", async () => {
    const req = { body: {}, user: { id: 'user-1' } };
    const options = buildOptions(req, 'custom-endpoint', { spec: 'auto', model: 'model-1' });
    await options.agent;

    expect(mockLoadPrimaryAgent).toHaveBeenCalledTimes(1);
    const [params, deps] = mockLoadPrimaryAgent.mock.calls[0];
    expect(params).toMatchObject({
      req,
      spec: 'auto',
      endpoint: 'custom-endpoint',
      agent_id: Constants.EPHEMERAL_AGENT_ID,
    });
    expect(deps).toEqual({
      getAgent: mockGetAgent,
      getMCPServerTools: mockGetMCPServerTools,
      getAccessibleMCPServers: mockGetAccessibleMCPServers,
      getConnectedMCPServers: mockGetConnectedMCPServers,
    });
  });

  it('keeps the requested agent id on the agents endpoint', async () => {
    const req = { body: {}, user: { id: 'user-1' } };
    await buildOptions(req, EModelEndpoint.agents, { agent_id: 'agent_1' }).agent;

    expect(mockLoadPrimaryAgent.mock.calls[0][0].agent_id).toBe('agent_1');
  });
});
