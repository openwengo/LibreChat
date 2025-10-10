import type { IToken, TokenCreateData, TokenQuery } from '@librechat/data-schemas';
import type { MCPTokenStore } from './types';
import { createTokenStoreCredentialReader } from './credentials';
import { configureTokenStore } from '../tokenStoreFactory';

/** A token backend at the storage boundary: records keyed exactly as the store writes them. */
function createMemoryStore(): MCPTokenStore & { records: Map<string, TokenCreateData> } {
  const records = new Map<string, TokenCreateData>();
  const key = (query: Pick<TokenQuery, 'userId' | 'identifier'>) =>
    `${String(query.userId)}|${String(query.identifier)}`;
  return {
    records,
    findToken: async (query) => {
      const record = records.get(key(query));
      return record && (!query.type || record.type === query.type)
        ? ({
            ...record,
            metadata: new Map(Object.entries(record.metadata ?? {})),
          } as unknown as IToken)
        : null;
    },
    createToken: async (data) => {
      records.set(key(data), data);
      return data as unknown as IToken;
    },
    updateToken: async () => null,
    deleteTokens: async () => ({ deletedCount: 0 }),
    listTokenUserIds: async () => [],
  };
}

describe('createTokenStoreCredentialReader', () => {
  const previousNamespace = process.env.MCP_OAUTH_NAMESPACE;

  afterEach(() => {
    if (previousNamespace === undefined) delete process.env.MCP_OAUTH_NAMESPACE;
    else process.env.MCP_OAUTH_NAMESPACE = previousNamespace;
  });

  it('reads the generations a deployment-scoped store holds for each server', async () => {
    process.env.MCP_OAUTH_NAMESPACE = 'deployment-a';
    const backend = createMemoryStore();
    const store = configureTokenStore({ config: null, defaultMethods: backend });
    const userId = 'user-1';
    await store.createToken({
      userId,
      type: 'mcp_oauth',
      identifier: 'mcp:db',
      token: 'access',
      expiresIn: 60,
      metadata: { credential_set_id: 'generation-1', authorization_id: 'sign-in-1' },
    });
    await store.createToken({
      userId,
      type: 'mcp_oauth_client',
      identifier: 'mcp:db:client',
      token: 'client',
      expiresIn: 60,
      metadata: { credential_set_id: 'generation-1' },
    });

    const read = createTokenStoreCredentialReader(() => store);

    expect([...backend.records.keys()]).toEqual([
      'user-1|mcp:deployment-a:db',
      'user-1|mcp:deployment-a:db:client',
    ]);
    await expect(read({ userId }, ['db', 'absent'])).resolves.toEqual([
      { server: 'db', credentialSetId: 'generation-1', authorizationId: 'sign-in-1' },
      /** Records written before sign-ins had an identity pin their generation. */
      { server: 'db', credentialSetId: 'generation-1', authorizationId: 'generation-1' },
    ]);
  });
});
