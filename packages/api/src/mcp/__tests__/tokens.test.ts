import { Types } from 'mongoose';
import { decryptV2 } from '@librechat/data-schemas';
import type { TokenMethods, IToken } from '@librechat/data-schemas';
import { MCPTokenStorage, getMCPOAuthLeaseId } from '~/mcp/oauth/tokens';
import { buildLegacyMCPOAuthTokenIdentifier } from '~/mcp/oauth/scope';

jest.mock('@librechat/data-schemas', () => ({
  ...jest.requireActual('@librechat/data-schemas'),
  decryptV2: jest.fn(),
}));

const mockDecryptV2 = decryptV2 as jest.MockedFunction<typeof decryptV2>;

describe('MCPTokenStorage', () => {
  beforeEach(() => {
    MCPTokenStorage.setEncryptionPreference(true);
  });

  afterAll(() => {
    jest.clearAllMocks();
  });

  describe('deleteUserTokens', () => {
    const userId = '000000001111111122222222';
    const serverName = 'test-server';
    const identifier = buildLegacyMCPOAuthTokenIdentifier(serverName);
    let mockDeleteToken: jest.MockedFunction<
      (filter: { userId: string; type: string; identifier: string }) => Promise<void>
    >;

    beforeEach(() => {
      jest.clearAllMocks();
      mockDeleteToken = jest.fn().mockResolvedValue(undefined);
    });

    it('should delete all OAuth-related tokens for a user and server', async () => {
      await MCPTokenStorage.deleteUserTokens({
        userId,
        serverName,
        deleteToken: mockDeleteToken,
      });

      expect(mockDeleteToken).toHaveBeenCalledTimes(3);
      expect(mockDeleteToken).toHaveBeenNthCalledWith(1, {
        userId,
        type: 'mcp_oauth_client',
        identifier: `${identifier}:client`,
      });
      expect(mockDeleteToken).toHaveBeenNthCalledWith(2, {
        userId,
        type: 'mcp_oauth',
        identifier,
      });
      expect(mockDeleteToken).toHaveBeenNthCalledWith(3, {
        userId,
        type: 'mcp_oauth_refresh',
        identifier: `${identifier}:refresh`,
      });
    });

    it('should handle deletion errors gracefully', async () => {
      mockDeleteToken.mockRejectedValueOnce(new Error('Deletion failed'));

      await expect(
        MCPTokenStorage.deleteUserTokens({
          userId,
          serverName,
          deleteToken: mockDeleteToken,
        }),
      ).rejects.toThrow('Deletion failed');

      expect(mockDeleteToken).toHaveBeenCalledTimes(1);
    });
  });

  describe('deleteClientRegistration', () => {
    const userId = '000000001111111122222222';
    const serverName = 'test-server';
    const identifier = buildLegacyMCPOAuthTokenIdentifier(serverName);
    let mockDeleteTokens: jest.MockedFunction<TokenMethods['deleteTokens']>;

    beforeEach(() => {
      jest.clearAllMocks();
      mockDeleteTokens = jest.fn().mockResolvedValue({ deletedCount: 1 });
    });

    it('should delete the client registration token', async () => {
      await MCPTokenStorage.deleteClientRegistration({
        userId,
        serverName,
        deleteTokens: mockDeleteTokens,
      });

      expect(mockDeleteTokens).toHaveBeenCalledTimes(1);
      expect(mockDeleteTokens).toHaveBeenCalledWith({
        userId,
        type: 'mcp_oauth_client',
        identifier: `${identifier}:client`,
      });
    });
  });

  describe('getClientInfoAndMetadata', () => {
    const userId = '000000001111111122222222';
    const serverName = 'test-server';
    const identifier = buildLegacyMCPOAuthTokenIdentifier(serverName);
    let mockFindToken: jest.MockedFunction<TokenMethods['findToken']>;

    beforeEach(() => {
      jest.clearAllMocks();
      mockFindToken = jest.fn();
    });

    it('should return null when no client info token exists', async () => {
      mockFindToken.mockResolvedValue(null);

      const result = await MCPTokenStorage.getClientInfoAndMetadata({
        userId,
        serverName,
        findToken: mockFindToken,
      });

      expect(result).toBeNull();
      expect(mockFindToken).toHaveBeenCalledWith({
        userId,
        type: 'mcp_oauth_client',
        identifier: `${identifier}:client`,
      });
    });

    it('should return client info and metadata when token exists', async () => {
      const clientInfo = {
        client_id: 'test-client-id',
        client_secret: 'test-secret',
      };

      const metadata = new Map<string, unknown>([
        ['serverUrl', 'https://test.example.com'],
        ['state', 'test-state'],
        ['encrypted', true],
      ]);

      const mockToken: IToken = {
        userId: new Types.ObjectId(userId),
        type: 'mcp_oauth_client',
        identifier: `${identifier}:client`,
        token: 'encrypted-token',
        metadata,
      } as IToken;

      mockFindToken.mockResolvedValue(mockToken);
      mockDecryptV2.mockResolvedValue(JSON.stringify(clientInfo));

      const result = await MCPTokenStorage.getClientInfoAndMetadata({
        userId,
        serverName,
        findToken: mockFindToken,
      });

      expect(result).not.toBeNull();
      expect(result?.clientInfo).toEqual(clientInfo);
      expect(result?.clientMetadata).toEqual({
        serverUrl: 'https://test.example.com',
        state: 'test-state',
        encrypted: true,
      });
      expect(mockDecryptV2).toHaveBeenCalledWith('encrypted-token');
    });

    it('should handle empty metadata', async () => {
      const clientInfo = {
        client_id: 'test-client-id',
      };

      const mockToken: IToken = {
        userId: new Types.ObjectId(userId),
        type: 'mcp_oauth_client',
        identifier: `${identifier}:client`,
        token: 'encrypted-token',
      } as IToken;

      mockFindToken.mockResolvedValue(mockToken);
      mockDecryptV2.mockResolvedValue(JSON.stringify(clientInfo));

      const result = await MCPTokenStorage.getClientInfoAndMetadata({
        userId,
        serverName,
        findToken: mockFindToken,
      });

      expect(result).not.toBeNull();
      expect(result?.clientInfo).toEqual(clientInfo);
      expect(result?.clientMetadata).toEqual({});
    });

    it('should handle metadata as plain object', async () => {
      const clientInfo = {
        client_id: 'test-client-id',
      };

      const metadata = {
        serverUrl: 'https://test.example.com',
        state: 'test-state',
        encrypted: true,
      };

      const mockToken: IToken = {
        userId: new Types.ObjectId(userId),
        type: 'mcp_oauth_client',
        identifier: `${identifier}:client`,
        token: 'encrypted-token',
        metadata: metadata as unknown, // runtime check
      } as IToken;

      mockFindToken.mockResolvedValue(mockToken);
      mockDecryptV2.mockResolvedValue(JSON.stringify(clientInfo));

      const result = await MCPTokenStorage.getClientInfoAndMetadata({
        userId,
        serverName,
        findToken: mockFindToken,
      });

      expect(result).not.toBeNull();
      expect(result?.clientInfo).toEqual(clientInfo);
      expect(result?.clientMetadata).toEqual(metadata);
    });

    it('should skip decryption when metadata indicates plain text', async () => {
      MCPTokenStorage.setEncryptionPreference(false);
      const clientInfo = { client_id: 'test-client-id' };
      const metadata = new Map([['encrypted', false]]);
      const mockToken: IToken = {
        userId: new Types.ObjectId(userId),
        type: 'mcp_oauth_client',
        identifier: `${identifier}:client`,
        token: JSON.stringify(clientInfo),
        metadata,
      } as IToken;

      mockFindToken.mockResolvedValue(mockToken);
      mockDecryptV2.mockResolvedValue(JSON.stringify(clientInfo));

      const result = await MCPTokenStorage.getClientInfoAndMetadata({
        userId,
        serverName,
        findToken: mockFindToken,
      });

      expect(mockDecryptV2).not.toHaveBeenCalled();
      expect(result?.clientInfo).toEqual(clientInfo);
    });
  });
});

describe('getMCPOAuthLeaseId', () => {
  const previousNamespace = process.env.MCP_OAUTH_NAMESPACE;

  afterEach(() => {
    if (previousNamespace === undefined) {
      delete process.env.MCP_OAUTH_NAMESPACE;
    } else {
      process.env.MCP_OAUTH_NAMESPACE = previousNamespace;
    }
  });

  it('keys the persistence fence by deployment, so deployments never wait on each other', () => {
    process.env.MCP_OAUTH_NAMESPACE = 'deployment-a';
    const first = getMCPOAuthLeaseId('user-1', 'server', 'tenant-a');
    process.env.MCP_OAUTH_NAMESPACE = 'deployment-b';
    const second = getMCPOAuthLeaseId('user-1', 'server', 'tenant-a');

    expect(first).not.toBe(second);
    expect(JSON.parse(first)).toEqual(['deployment-a', 'tenant-a', 'user-1', 'server']);
  });
});
