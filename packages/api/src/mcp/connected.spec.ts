import { logger } from '@librechat/data-schemas';
import type { ConnectedServerDeps, ReadinessLookups } from './connected';
import type { ParsedServerConfig } from '~/mcp/types';
import { createConnectedServerResolver } from './connected';

const user = { id: 'user-1', role: 'USER' };

const server = (overrides: Partial<ParsedServerConfig> = {}): ParsedServerConfig =>
  ({
    type: 'streamable-http',
    url: 'https://mcp.example.com/mcp',
    ...overrides,
  }) as ParsedServerConfig;

const oauth = (overrides: Partial<ParsedServerConfig> = {}) =>
  server({ requiresOAuth: true, ...overrides });

const withVars = () =>
  server({ customUserVars: { API_KEY: { title: 'API key', description: 'Your key' } } });

interface Fakes {
  cached?: string[];
  authorized?: string[];
  configured?: string[];
  failing?: string[];
  /** Servers whose stored sign-in nothing can tell. */
  unknown?: string[];
  /** Catalog generations by server; a missing one reads as `gen-0`. */
  generations?: Record<string, string>;
  now?: () => number;
}

function setup({
  cached = [],
  authorized = [],
  configured = [],
  failing = [],
  unknown = [],
  generations = {},
  now,
}: Fakes = {}) {
  const getMCPServerTools = jest.fn(async (_userId: string, name: string) =>
    cached.includes(name) ? { [`tool_mcp_${name}`]: {} } : null,
  );
  const hasAuthorization = jest.fn(async (name: string) => {
    if (failing.includes(name)) {
      throw new Error('token store unavailable');
    }
    if (unknown.includes(name)) {
      return undefined;
    }
    return authorized.includes(name);
  });
  const getConfigurationState = jest.fn(async (name: string, config: ParsedServerConfig) => {
    if (config.customUserVars == null) {
      return undefined;
    }
    return configured.includes(name) ? 'configured' : 'needs_configuration';
  }) as jest.MockedFunction<ReadinessLookups['getConfigurationState']>;
  const createReadinessLookups = jest.fn(() => ({ getConfigurationState, hasAuthorization }));
  const getCatalogGeneration = jest.fn(async (_userId: string, name: string) => {
    const generation = generations[name] ?? 'gen-0';
    if (generation === 'unreadable') {
      throw new Error('tool cache unavailable');
    }
    return generation;
  });
  const deps: ConnectedServerDeps = {
    getMCPServerTools,
    getCatalogGeneration,
    createReadinessLookups,
    recheckMs: 1000,
    now,
  };
  return {
    resolve: createConnectedServerResolver(deps),
    getMCPServerTools,
    hasAuthorization,
    createReadinessLookups,
  };
}

describe('createConnectedServerResolver', () => {
  it('takes a server that needs nothing from the user without reading anything', async () => {
    const { resolve, getMCPServerTools, createReadinessLookups } = setup();
    const accessible = { shared: server() };

    await expect(resolve({ user, selection: true, accessible })).resolves.toEqual(['shared']);
    expect(getMCPServerTools).not.toHaveBeenCalled();
    expect(createReadinessLookups).not.toHaveBeenCalled();
  });

  it('takes a server with a cached catalog without reading its stored sign-in', async () => {
    const { resolve, hasAuthorization } = setup({ cached: ['gdocs'] });

    await expect(
      resolve({ user, selection: true, accessible: { gdocs: oauth() } }),
    ).resolves.toEqual(['gdocs']);
    expect(hasAuthorization).not.toHaveBeenCalled();
  });

  it('reads the stored sign-in of uncached servers, once per user and check', async () => {
    const { resolve, hasAuthorization, createReadinessLookups } = setup({ authorized: ['gmail'] });
    const accessible = { gmail: oauth(), drive: oauth() };

    await expect(resolve({ user, selection: true, accessible })).resolves.toEqual(['gmail']);
    expect(createReadinessLookups).toHaveBeenCalledTimes(1);
    expect(createReadinessLookups).toHaveBeenCalledWith(user, accessible);
    expect(hasAuthorization.mock.calls.map(([name]) => name).sort()).toEqual(['drive', 'gmail']);
  });

  it('does not read an unconnected server again before the recheck delay', async () => {
    let time = 0;
    const { resolve, hasAuthorization } = setup({ now: () => time });
    const accessible = { drive: oauth() };

    await resolve({ user, selection: true, accessible });
    time = 999;
    await expect(resolve({ user, selection: true, accessible })).resolves.toEqual([]);
    expect(hasAuthorization).toHaveBeenCalledTimes(1);

    time = 1000;
    await resolve({ user, selection: true, accessible });
    expect(hasAuthorization).toHaveBeenCalledTimes(2);
  });

  it('reads a remembered server again at once when its credentials changed', async () => {
    const generations: Record<string, string> = { crm: 'gen-1' };
    const configured: string[] = [];
    const { resolve, createReadinessLookups } = setup({ generations, configured, now: () => 0 });
    const accessible = { crm: withVars() };

    await expect(resolve({ user, selection: true, accessible })).resolves.toEqual([]);
    /** Saving the variables clears the catalog and publishes a new generation. */
    configured.push('crm');
    generations.crm = 'gen-2';
    await expect(resolve({ user, selection: true, accessible })).resolves.toEqual(['crm']);
    expect(createReadinessLookups).toHaveBeenCalledTimes(2);
  });

  it('checks every turn a server whose generation cannot be read', async () => {
    const { resolve, hasAuthorization } = setup({
      generations: { drive: 'unreadable' },
      now: () => 0,
    });
    const accessible = { drive: oauth() };

    await resolve({ user, selection: true, accessible });
    await resolve({ user, selection: true, accessible });
    expect(hasAuthorization).toHaveBeenCalledTimes(2);
  });

  it('remembers unconnected servers per user', async () => {
    const { resolve, hasAuthorization } = setup({ now: () => 0 });
    const accessible = { drive: oauth() };

    await resolve({ user, selection: true, accessible });
    await resolve({ user: { id: 'user-2' }, selection: true, accessible });
    expect(hasAuthorization).toHaveBeenCalledTimes(2);
  });

  it('takes a server connected since, through its catalog, during the recheck delay', async () => {
    const cached: string[] = [];
    const { resolve } = setup({ cached, now: () => 0 });
    const accessible = { drive: oauth() };

    await expect(resolve({ user, selection: true, accessible })).resolves.toEqual([]);
    cached.push('drive');
    await expect(resolve({ user, selection: true, accessible })).resolves.toEqual(['drive']);
  });

  it('takes a server whose variables are filled in, and leaves one that still needs them', async () => {
    const { resolve, hasAuthorization } = setup({ configured: ['crm'] });
    const accessible = { crm: withVars(), jira: withVars() };

    await expect(resolve({ user, selection: true, accessible })).resolves.toEqual(['crm']);
    expect(hasAuthorization).not.toHaveBeenCalled();
  });

  it('leaves out a server it could not read, without remembering it, and says so', async () => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => logger);
    const failing = ['gmail'];
    const { resolve, hasAuthorization } = setup({ failing, authorized: ['gmail'], now: () => 0 });
    const accessible = { gmail: oauth() };

    await expect(resolve({ user, selection: true, accessible })).resolves.toEqual([]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[MCP]'), { servers: 1 });

    failing.length = 0;
    await expect(resolve({ user, selection: true, accessible })).resolves.toEqual(['gmail']);
    expect(hasAuthorization).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it('leaves out a server whose sign-in nothing can tell, without remembering it', async () => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => logger);
    const unknown = ['gmail'];
    const { resolve, hasAuthorization } = setup({ unknown, authorized: ['gmail'], now: () => 0 });
    const accessible = { gmail: oauth() };

    await expect(resolve({ user, selection: true, accessible })).resolves.toEqual([]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[MCP]'), { servers: 1 });

    unknown.length = 0;
    await expect(resolve({ user, selection: true, accessible })).resolves.toEqual(['gmail']);
    expect(hasAuthorization).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it('takes only what the chat picker offers when every server is considered', async () => {
    const { resolve } = setup();
    const accessible = {
      shared: server(),
      hidden: server({ chatMenu: false }),
      agentOnly: server({ consumeOnly: true }),
    };

    await expect(resolve({ user, selection: true, accessible })).resolves.toEqual(['shared']);
  });

  it('leaves a server with `mcpAuto: false` to the user unless the spec names it', async () => {
    const { resolve } = setup({ cached: ['gmail'] });
    const accessible = {
      shared: server({ mcpAuto: true }),
      iframe: server({ mcpAuto: false }),
      gmail: oauth({ mcpAuto: false }),
    };

    await expect(resolve({ user, selection: true, accessible })).resolves.toEqual(['shared']);
    await expect(resolve({ user, selection: ['iframe', 'gmail'], accessible })).resolves.toEqual([
      'iframe',
      'gmail',
    ]);
  });

  it('considers a named server the picker hides, and ignores names the user cannot reach', async () => {
    const { resolve } = setup();
    const accessible = { shared: server(), hidden: server({ chatMenu: false }) };

    await expect(
      resolve({ user, selection: ['hidden', 'unknown', 'hidden'], accessible }),
    ).resolves.toEqual(['hidden']);
  });

  it('keeps the order the servers were considered in', async () => {
    const { resolve } = setup({ cached: ['b'], authorized: ['c'] });
    const accessible = { a: server(), b: oauth(), c: oauth(), d: oauth() };

    await expect(resolve({ user, selection: ['d', 'c', 'b', 'a'], accessible })).resolves.toEqual([
      'c',
      'b',
      'a',
    ]);
  });
});
