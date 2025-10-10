import type { TokenDeleteResult, TokenQuery } from '@librechat/data-schemas';
import type { MCPTokenStore } from './types';

/** The token methods account erasure takes (`UserErasureDeps`), read through the token store. */
export interface TokenStoreErasureMethods {
  deleteTokens: (query: TokenQuery) => Promise<TokenDeleteResult>;
  findMCPServerOAuthTokenUserIds: (serverName: string, tenantId?: string) => Promise<string[]>;
  /** One page of the same users in ascending id order, for a server withdrawn from the marketplace. */
  findMCPServerOAuthTokenUserIdPage: (params: {
    serverName: string;
    tenantId?: string;
    after?: string;
    limit: number;
  }) => Promise<string[]>;
}

export interface TokenStoreErasureParams {
  /** The configured MCP token store, resolved on each call (it is configured at startup). */
  getStore: () => MCPTokenStore;
  /** MongoDB token deletion, for the tokens the store does not hold (verification, reset, ...). */
  deleteTokens: (query: TokenQuery) => Promise<TokenDeleteResult>;
}

/**
 * MCP OAuth credentials live in the configured token store: under the deployment namespace, and
 * possibly in AWS. Erasing an account therefore deletes its tokens from the store as well as from
 * MongoDB, and the users holding credentials for a removed MCP server are listed by the store,
 * so they are revoked whichever backend holds them.
 */
export function createTokenStoreErasureMethods({
  getStore,
  deleteTokens,
}: TokenStoreErasureParams): TokenStoreErasureMethods {
  function findMCPServerOAuthTokenUserIds(
    serverName: string,
    tenantId?: string,
  ): Promise<string[]> {
    const identifier = `mcp:${serverName}`;
    /** Server names are unique per tenant, so a tenantless owner only matches tenantless tokens. */
    return getStore().listTokenUserIds(
      [identifier, `${identifier}:client`, `${identifier}:refresh`],
      { tenantId: tenantId ?? null },
    );
  }
  return {
    async deleteTokens(query) {
      await getStore().deleteTokens(query);
      return deleteTokens(query);
    },
    findMCPServerOAuthTokenUserIds,
    async findMCPServerOAuthTokenUserIdPage({ serverName, tenantId, after, limit }) {
      const userIds = await findMCPServerOAuthTokenUserIds(serverName, tenantId);
      return userIds
        .filter((userId) => after === undefined || userId > after)
        .sort()
        .slice(0, limit);
    },
  };
}
