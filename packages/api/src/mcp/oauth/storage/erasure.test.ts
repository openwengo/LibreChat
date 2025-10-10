import type { MCPTokenStore } from './types';
import { createTokenStoreErasureMethods } from './erasure';

function createStore(): jest.Mocked<MCPTokenStore> {
  return {
    findToken: jest.fn(),
    createToken: jest.fn(),
    updateToken: jest.fn(),
    deleteTokens: jest.fn().mockResolvedValue({ deletedCount: 2 }),
    listTokenUserIds: jest.fn().mockResolvedValue(['user-a', 'user-b']),
  };
}

describe('createTokenStoreErasureMethods', () => {
  it('deletes a user’s tokens from the store, then from MongoDB', async () => {
    const store = createStore();
    const calls: string[] = [];
    store.deleteTokens.mockImplementation(async () => {
      calls.push('store');
      return { deletedCount: 2 };
    });
    const deleteTokens = jest.fn(async () => {
      calls.push('mongo');
      return { deletedCount: 3 };
    });
    const methods = createTokenStoreErasureMethods({ getStore: () => store, deleteTokens });

    const result = await methods.deleteTokens({ userId: 'user-1' });

    expect(store.deleteTokens).toHaveBeenCalledWith({ userId: 'user-1' });
    expect(deleteTokens).toHaveBeenCalledWith({ userId: 'user-1' });
    expect(calls).toEqual(['store', 'mongo']);
    expect(result).toEqual({ deletedCount: 3 });
  });

  it('does not delete from MongoDB when the store fails', async () => {
    const store = createStore();
    store.deleteTokens.mockRejectedValue(new Error('AWS unavailable'));
    const deleteTokens = jest.fn();
    const methods = createTokenStoreErasureMethods({ getStore: () => store, deleteTokens });

    await expect(methods.deleteTokens({ userId: 'user-1' })).rejects.toThrow('AWS unavailable');
    expect(deleteTokens).not.toHaveBeenCalled();
  });

  it("lists a server's credential holders through the store, in the owner's tenant", async () => {
    const store = createStore();
    const methods = createTokenStoreErasureMethods({
      getStore: () => store,
      deleteTokens: jest.fn(),
    });

    await expect(methods.findMCPServerOAuthTokenUserIds('github', 'tenant-a')).resolves.toEqual([
      'user-a',
      'user-b',
    ]);
    expect(store.listTokenUserIds).toHaveBeenCalledWith(
      ['mcp:github', 'mcp:github:client', 'mcp:github:refresh'],
      { tenantId: 'tenant-a' },
    );

    await methods.findMCPServerOAuthTokenUserIds('github');
    expect(store.listTokenUserIds).toHaveBeenLastCalledWith(expect.any(Array), { tenantId: null });
  });

  it('pages the credential holders in ascending order', async () => {
    const store = createStore();
    store.listTokenUserIds.mockResolvedValue(['c', 'a', 'b']);
    const { findMCPServerOAuthTokenUserIdPage: page } = createTokenStoreErasureMethods({
      getStore: () => store,
      deleteTokens: jest.fn(),
    });

    await expect(page({ serverName: 'github', limit: 2 })).resolves.toEqual(['a', 'b']);
    await expect(page({ serverName: 'github', after: 'b', limit: 2 })).resolves.toEqual(['c']);
    await expect(page({ serverName: 'github', after: 'c', limit: 2 })).resolves.toEqual([]);
  });

  it('resolves the store on each call, so a store configured after creation is used', async () => {
    const early = createStore();
    const configured = createStore();
    let current = early;
    const methods = createTokenStoreErasureMethods({
      getStore: () => current,
      deleteTokens: jest.fn().mockResolvedValue({ deletedCount: 0 }),
    });

    current = configured;
    await methods.deleteTokens({ userId: 'user-1' });
    await methods.findMCPServerOAuthTokenUserIds('github');

    expect(early.deleteTokens).not.toHaveBeenCalled();
    expect(early.listTokenUserIds).not.toHaveBeenCalled();
    expect(configured.deleteTokens).toHaveBeenCalled();
    expect(configured.listTokenUserIds).toHaveBeenCalled();
  });
});
