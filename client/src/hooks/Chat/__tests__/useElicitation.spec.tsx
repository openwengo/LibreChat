import React from 'react';
import { dataService } from 'librechat-data-provider';
import { act, renderHook } from '@testing-library/react';
import { Provider as JotaiProvider, createStore } from 'jotai';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ElicitationState } from 'librechat-data-provider';
import { elicitationsByToolCallAtom, addElicitation } from '~/store/elicitation';
import { useElicitation, useRespondToElicitation } from '../useElicitation';

jest.mock('librechat-data-provider', () => {
  const actual =
    jest.requireActual<typeof import('librechat-data-provider')>('librechat-data-provider');
  return { ...actual, dataService: { ...actual.dataService } };
});

const elicitation: ElicitationState = {
  id: 'elicitation-1',
  serverName: 'forms',
  userId: 'user-1',
  tool_call_id: 'call-1',
  timestamp: 1,
  request: { message: 'City?', requestedSchema: { type: 'object', properties: {} } },
};

function setup<T>(hook: () => T) {
  const store = createStore();
  store.set(elicitationsByToolCallAtom, addElicitation({}, elicitation));
  const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <JotaiProvider store={store}>{children}</JotaiProvider>
    </QueryClientProvider>
  );
  return { store, ...renderHook(hook, { wrapper }) };
}

describe('useElicitation', () => {
  afterEach(() => jest.restoreAllMocks());

  it('shows an elicitation only on the tool call that is waiting for it', () => {
    expect(setup(() => useElicitation('call-1')).result.current).toEqual(elicitation);
    expect(setup(() => useElicitation('call-2')).result.current).toBeNull();
  });

  it('closes the form once the server accepted the answer', async () => {
    const respond = jest
      .spyOn(dataService, 'respondToElicitation')
      .mockResolvedValue({ success: true, message: 'ok' });
    const { result, store } = setup(() => useRespondToElicitation('elicitation-1'));

    await act(() => result.current({ action: 'decline' }));

    expect(respond).toHaveBeenCalledWith('elicitation-1', { action: 'decline' });
    expect(store.get(elicitationsByToolCallAtom)).toEqual({});
  });

  it('keeps the form for a retry when the answer did not reach its elicitation', async () => {
    jest.spyOn(dataService, 'respondToElicitation').mockRejectedValue(new Error('404'));
    const { result, store } = setup(() => useRespondToElicitation('elicitation-1'));

    await expect(act(() => result.current({ action: 'cancel' }))).rejects.toThrow('404');

    expect(store.get(elicitationsByToolCallAtom)).toEqual({ 'call-1': elicitation });
  });
});
