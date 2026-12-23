import { logger } from '@librechat/data-schemas';
import type { TModelSpec } from 'librechat-data-provider';
import type { ConnectedServerQuery, ConnectedServerResolver } from '~/mcp/connected';
import type { EphemeralMCPServerSources } from './toggles';
import type { ParsedServerConfig } from '~/mcp/types';
import { synthesizeToggleToolOptions, resolveEphemeralMCPServers } from './toggles';
import { TOOL_SELECTION_WILDCARD } from './selection';

const spec = (overrides: Partial<TModelSpec>): TModelSpec =>
  ({
    name: 'spec',
    label: 'Spec',
    preset: { endpoint: 'openai', model: 'gpt-4' },
    ...overrides,
  }) as TModelSpec;

describe('synthesizeToggleToolOptions', () => {
  it('composes the deferral selection with background and intent selections', () => {
    const toolOptions = synthesizeToggleToolOptions({
      modelSpec: spec({ deferLoading: ['web_search'], runInBackground: true }),
    });
    expect(toolOptions).toEqual({
      [TOOL_SELECTION_WILDCARD]: { run_in_background: true, defer_loading: false },
      web_search: { defer_loading: true },
    });
  });

  it('returns nothing when no selection applies', () => {
    expect(synthesizeToggleToolOptions({ modelSpec: spec({}) })).toBeUndefined();
  });
});

describe('resolveEphemeralMCPServers with mcpAuto', () => {
  const accessible = {
    picked: { type: 'streamable-http', url: 'https://picked.example.com/mcp' },
    connected: { type: 'streamable-http', url: 'https://connected.example.com/mcp' },
  } as unknown as Record<string, ParsedServerConfig>;

  const sources = (overrides: Partial<EphemeralMCPServerSources> = {}) => ({
    selected: ['picked'],
    specServers: undefined,
    userId: 'user-1',
    role: 'USER',
    getAccessibleMCPServers: jest.fn(async () => accessible),
    getConnectedMCPServers: jest.fn<ReturnType<ConnectedServerResolver>, [ConnectedServerQuery]>(
      async () => ['connected'],
    ),
    ...overrides,
  });

  it('adds the connected servers to the selection, with one accessibility lookup', async () => {
    const input = sources({ auto: true });

    await expect(resolveEphemeralMCPServers(input)).resolves.toEqual(['picked', 'connected']);
    expect(input.getAccessibleMCPServers).toHaveBeenCalledTimes(1);
    expect(input.getConnectedMCPServers).toHaveBeenCalledWith({
      user: { id: 'user-1', role: 'USER' },
      selection: true,
      accessible,
    });
  });

  it('resolves placeholders for the request user when one is given', async () => {
    const user = { id: 'user-1', role: 'USER', email: 'someone@example.com' };
    const input = sources({ auto: ['connected'], user });

    await resolveEphemeralMCPServers(input);
    expect(input.getConnectedMCPServers).toHaveBeenCalledWith(
      expect.objectContaining({ user, selection: ['connected'] }),
    );
  });

  it('keeps an empty selection a deselection of the picker, not of the connected servers', async () => {
    const input = sources({ auto: true, selected: [] });

    await expect(resolveEphemeralMCPServers(input)).resolves.toEqual(['connected']);
  });

  it('adds nothing without mcpAuto', async () => {
    for (const auto of [undefined, false]) {
      const input = sources({ auto });

      await expect(resolveEphemeralMCPServers(input)).resolves.toEqual(['picked']);
      expect(input.getConnectedMCPServers).not.toHaveBeenCalled();
    }
  });

  it('adds nothing once the user turned it off, and ignores any other value', async () => {
    const off = sources({ auto: true, toggles: { mcp_auto: false } });
    await expect(resolveEphemeralMCPServers(off)).resolves.toEqual(['picked']);
    expect(off.getConnectedMCPServers).not.toHaveBeenCalled();

    const on = sources({ auto: true, toggles: { mcp_auto: true } });
    await expect(resolveEphemeralMCPServers(on)).resolves.toEqual(['picked', 'connected']);
  });

  it('cannot be turned on by a request whose spec does not offer it', async () => {
    const input = sources({ auto: undefined, toggles: { mcp_auto: true } });

    await expect(resolveEphemeralMCPServers(input)).resolves.toEqual(['picked']);
    expect(input.getConnectedMCPServers).not.toHaveBeenCalled();
  });

  it('leaves excluded servers out of what it considers, but not out of the selection', async () => {
    const input = sources({
      auto: true,
      toggles: { mcp_excluded: ['picked', 'connected', 'unknown'] },
      getConnectedMCPServers: jest.fn(async ({ accessible: offered }: ConnectedServerQuery) =>
        Object.keys(offered),
      ),
    });

    await expect(resolveEphemeralMCPServers(input)).resolves.toEqual(['picked']);
    expect(input.getConnectedMCPServers).toHaveBeenCalledWith(
      expect.objectContaining({ accessible: {} }),
    );
  });

  it('reads a malformed exclusion as none', async () => {
    const toggles = { mcp_excluded: 'connected' as unknown as string[] };
    const input = sources({ auto: true, toggles });

    await expect(resolveEphemeralMCPServers(input)).resolves.toEqual(['picked', 'connected']);
  });

  it('keeps the selection when the accessible servers cannot be resolved', async () => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => logger);
    const input = sources({
      auto: true,
      getAccessibleMCPServers: jest.fn(async () => {
        throw new Error('registry unavailable');
      }),
    });

    await expect(resolveEphemeralMCPServers(input)).resolves.toEqual(['picked']);
    expect(input.getConnectedMCPServers).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
