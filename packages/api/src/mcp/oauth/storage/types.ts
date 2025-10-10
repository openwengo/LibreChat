import type { TAwsTokenStoreConfig, TokenStoreBackend } from 'librechat-data-provider';
import type { TokenCreateData, TokenMethods } from '@librechat/data-schemas';

export type MCPTokenMethods = Pick<
  TokenMethods,
  'findToken' | 'createToken' | 'updateToken' | 'deleteTokens'
>;

export interface TokenUserListOptions {
  /**
   * Only owners in this tenant (`null`: tenantless records). Backends whose records carry no
   * tenant, such as the AWS stores, ignore it.
   */
  tenantId?: string | null;
}

/** Lists the users holding a token under any of the given identifiers. */
export type MCPTokenUserLister = (
  identifiers: readonly string[],
  options?: TokenUserListOptions,
) => Promise<string[]>;

/** The MCP token methods every backend provides, plus owner listing for server teardown. */
export interface MCPTokenStore extends MCPTokenMethods {
  listTokenUserIds: MCPTokenUserLister;
}

export interface TokenMethodFactoryOptions {
  awsConfig?: TAwsTokenStoreConfig;
  retry?: RetryOptions;
}

export interface RetryOptions {
  maxAttempts?: number;
  backoffMs?: number;
}

export interface TokenDataEnvelope {
  userId: string;
  identifier?: string;
  type?: string;
  token: string;
  createdAt: Date;
  expiresAt: Date;
  metadata?: Map<string, unknown> | Record<string, unknown> | null;
}

export interface TokenRecordPayload {
  userId: string;
  identifier?: string;
  type?: string;
  token: string;
  createdAt: string;
  expiresAt: string;
  metadata?: Record<string, unknown>;
  encrypted?: boolean;
}

export type TokenStoreBackendOption = TokenStoreBackend;

export interface ConfigureTokenStoreParams {
  backend: TokenStoreBackendOption;
  encryptBeforeStore: boolean;
  tokenMethods: MCPTokenStore;
  awsConfig?: TAwsTokenStoreConfig;
  retry?: RetryOptions;
}

export interface TokenConversions {
  toRecord: (
    token: TokenCreateData,
    createdAt: Date,
    expiresAt: Date,
    encrypted: boolean,
  ) => TokenRecordPayload;
  toToken: (record: TokenRecordPayload) => TokenDataEnvelope;
}

export type TokenMethodFactory = (options: TokenMethodFactoryOptions) => MCPTokenStore;

export interface AwsBaseOptions {
  prefix: string;
  region?: string;
  kmsKeyId?: string;
  retry?: RetryOptions;
}

export type AwsTokenRecord = TokenRecordPayload;
