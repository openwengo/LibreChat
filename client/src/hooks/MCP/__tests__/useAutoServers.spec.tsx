import { createStore, Provider } from 'jotai';
import { act, renderHook } from '@testing-library/react';
import type { TEphemeralAgent, TModelSpec } from 'librechat-data-provider';
import type { ReactNode } from 'react';
import { useAutoServers, useSubmittedToggles, withAutoServers } from '../useAutoServers';
import { mcpAutoAtom, mcpExcludedAtom } from '~/store';

const withStore = () => {
  const store = createStore();
  store.set(mcpAutoAtom, true);
  store.set(mcpExcludedAtom, []);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <Provider store={store}>{children}</Provider>
  );
  return { store, wrapper };
};

describe('useAutoServers', () => {
  it.each<TModelSpec['mcpAuto']>([undefined, false, []])(
    'offers nothing under a spec whose mcpAuto is %p',
    (mcpAuto) => {
      const { wrapper } = withStore();
      expect(renderHook(() => useAutoServers(mcpAuto), { wrapper }).result.current).toBeUndefined();
    },
  );

  it('is on until the user turns it off, and remembers the servers kept out', () => {
    const { store, wrapper } = withStore();
    const { result } = renderHook(() => useAutoServers(true), { wrapper });
    expect(result.current).toMatchObject({ offered: true, enabled: true });
    expect(result.current?.excluded.size).toBe(0);

    act(() => result.current?.setExcluded('github', true));
    act(() => result.current?.setExcluded('github', true));
    act(() => result.current?.setExcluded('jira', true));
    expect(store.get(mcpExcludedAtom)).toEqual(['github', 'jira']);

    act(() => result.current?.setExcluded('github', false));
    act(() => result.current?.setEnabled(false));
    expect(result.current?.enabled).toBe(false);
    expect([...(result.current?.excluded ?? [])]).toEqual(['jira']);
  });

  it('reads a damaged stored list as empty', () => {
    const { store, wrapper } = withStore();
    store.set(mcpExcludedAtom, { github: true } as unknown as string[]);
    const { result } = renderHook(() => useAutoServers(true), { wrapper });
    expect(result.current?.excluded.size).toBe(0);
  });
});

describe('withAutoServers', () => {
  const agent: TEphemeralAgent = { mcp: ['github'], web_search: true };

  it('adds nothing while the preferences are at their defaults', () => {
    expect(withAutoServers(agent, { enabled: true, excluded: [] })).toEqual(agent);
    expect(withAutoServers(null, { enabled: true, excluded: [] })).toBeNull();
  });

  it('sends the mode only when it is off, and the exclusions only while it is on', () => {
    expect(withAutoServers(agent, { enabled: false, excluded: ['jira'] })).toEqual({
      ...agent,
      mcp_auto: false,
    });
    expect(withAutoServers(agent, { enabled: true, excluded: ['jira'] })).toEqual({
      ...agent,
      mcp_excluded: ['jira'],
    });
    expect(withAutoServers(null, { enabled: false, excluded: [] })).toEqual({ mcp_auto: false });
  });

  it('drops what an earlier turn left on the conversation', () => {
    const earlier: TEphemeralAgent = { ...agent, mcp_auto: false, mcp_excluded: ['jira'] };
    expect(withAutoServers(earlier, { enabled: true, excluded: [] })).toEqual(agent);
  });
});

describe('useSubmittedToggles', () => {
  it('reads the preferences when a turn is sent, not when it was rendered', () => {
    const { store, wrapper } = withStore();
    const getToggles = jest.fn(() => ({ mcp: [] }));
    const { result } = renderHook(() => useSubmittedToggles(getToggles, true), { wrapper });

    store.set(mcpExcludedAtom, ['jira']);
    expect(result.current('convo-1')).toEqual({ mcp: [], mcp_excluded: ['jira'] });
    expect(getToggles).toHaveBeenCalledWith('convo-1');
  });

  it('leaves the toggles alone when no spec offers mcpAuto', () => {
    const { store, wrapper } = withStore();
    store.set(mcpAutoAtom, false);
    const agent = { mcp: [] };
    const { result } = renderHook(() => useSubmittedToggles(() => agent, false), { wrapper });
    expect(result.current('convo-1')).toBe(agent);
  });
});
