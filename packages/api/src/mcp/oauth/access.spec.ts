import { canAccessMCPOAuthFlow } from './access';
import { MCPOAuthHandler } from './handler';

const userId = 'user-123';
const namespace = 'test-deployment';

describe('canAccessMCPOAuthFlow', () => {
  const previousNamespace = process.env.MCP_OAUTH_NAMESPACE;

  beforeAll(() => {
    process.env.MCP_OAUTH_NAMESPACE = namespace;
  });

  afterAll(() => {
    if (previousNamespace === undefined) {
      delete process.env.MCP_OAUTH_NAMESPACE;
    } else {
      process.env.MCP_OAUTH_NAMESPACE = previousNamespace;
    }
  });

  it.each([
    [undefined, 'server'],
    [undefined, 'server:with:colons'],
    ['tenant-a', 'server'],
    ['tenant/a', 'server'],
  ])('allows the owner of the flow generated in tenant %s for %s', (tenantId, serverName) => {
    const flowId = MCPOAuthHandler.generateFlowId(userId, serverName, tenantId);
    expect(flowId.startsWith(`${namespace}:`)).toBe(true);
    expect(canAccessMCPOAuthFlow(flowId, userId, tenantId)).toBe(true);
  });

  it.each([
    ['user-123:server', undefined],
    ['tenant:tenant-a:user-123:server', 'tenant-a'],
    ['tenant:tenant%2Fa:user-123:server', 'tenant/a'],
  ])('still allows the owner of legacy flow %s in tenant %s', (flowId, tenantId) => {
    expect(canAccessMCPOAuthFlow(flowId, userId, tenantId)).toBe(true);
  });

  it.each([
    [`${namespace}:system:server`, undefined],
    [`${namespace}:tenant:tenant-a:system:server`, 'tenant-a'],
    ['system:server', undefined],
    ['tenant:tenant-a:system:server', 'tenant-a'],
    ['tenant:tenant-a:system:server', 'tenant-b'],
    ['tenant:tenant-a:system:server', undefined],
  ])('denies system flow %s in tenant %s', (flowId, tenantId) => {
    expect(canAccessMCPOAuthFlow(flowId, userId, tenantId)).toBe(false);
    expect(canAccessMCPOAuthFlow(flowId, 'system', tenantId)).toBe(false);
  });

  it.each([
    [`${namespace}:other-user:server`, undefined],
    [`${namespace}:tenant:tenant-a:other-user:server`, 'tenant-a'],
    [`${namespace}:tenant:tenant-a:user-123:server`, 'tenant-b'],
    [`${namespace}:tenant:tenant-a:user-123:server`, undefined],
    ['other-user:server', undefined],
    ['tenant:tenant-a:user-123:server', 'tenant-b'],
  ])('denies another principal access to %s in tenant %s', (flowId, tenantId) => {
    expect(canAccessMCPOAuthFlow(flowId, userId, tenantId)).toBe(false);
  });

  it.each([
    ['other-deployment:user-123:server', undefined],
    ['other-deployment:tenant:tenant-a:user-123:server', 'tenant-a'],
  ])("denies the owner another deployment's flow %s in tenant %s", (flowId, tenantId) => {
    expect(canAccessMCPOAuthFlow(flowId, userId, tenantId)).toBe(false);
  });

  it.each([
    '',
    'user-123',
    ':server',
    'user-123:',
    'tenant::user-123:server',
    'tenant:tenant-a::server',
    'tenant:tenant-a:user-123:',
    'tenant:%ZZ:user-123:server',
  ])('denies malformed flow ID %s', (flowId) => {
    expect(canAccessMCPOAuthFlow(flowId, userId)).toBe(false);
  });
});
