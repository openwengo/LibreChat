import type { OAuthCredentialReader } from '@librechat/data-schemas';
import type { MCPTokenMethods } from './types';
import { getCredentialSetId } from '../tokens';

const OAUTH_RECORDS = [
  ['mcp_oauth', ''],
  ['mcp_oauth_refresh', ':refresh'],
  ['mcp_oauth_client', ':client'],
] as const;

/**
 * Reads the credential generations tool approvals pin from the configured token store, so the
 * epoch an approval records matches the one the live connection presents at dispatch.
 */
export function createTokenStoreCredentialReader(
  getMethods: () => Pick<MCPTokenMethods, 'findToken'>,
): OAuthCredentialReader {
  return async ({ userId }, servers) => {
    const { findToken } = getMethods();
    const records = await Promise.all(
      servers.flatMap((server) =>
        OAUTH_RECORDS.map(async ([type, suffix]) => {
          const token = await findToken({ userId, type, identifier: `mcp:${server}${suffix}` });
          return token ? [{ server, credentialSetId: getCredentialSetId(token) }] : [];
        }),
      ),
    );
    return records.flat();
  };
}
