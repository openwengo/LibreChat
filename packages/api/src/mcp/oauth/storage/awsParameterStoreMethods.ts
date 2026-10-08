import { logger } from '@librechat/data-schemas';
import { tokenStoreAwsRateLimitDefaults } from 'librechat-data-provider';
import {
  DeleteParameterCommand,
  GetParameterCommand,
  GetParametersByPathCommand,
  Parameter,
  PutParameterCommand,
  SSMClient,
} from '@aws-sdk/client-ssm';
import type { TokenQuery } from '@librechat/data-schemas';
import type {
  MCPTokenStore,
  MCPTokenMethods,
  TokenRecordPayload,
  TokenMethodFactoryOptions,
} from './types';
import {
  buildResourceName,
  extractEncryptedFlag,
  metadataToObject,
  objectToMetadataMap,
  parseResourceOwner,
  resolvePrefixTemplate,
  sanitizeSegment,
  toIdentifierPath,
  toTokenDataEnvelope,
  toTokenRecordPayload,
} from './awsUtils';
import { createAwsLimiter } from './limiter';
import { matchesTokenQuery } from './guards';

const ACCESS_TYPE = 'SecureString';

export function createParameterStoreTokenMethods({
  awsConfig,
  retry,
}: TokenMethodFactoryOptions): MCPTokenStore {
  const region = awsConfig?.region;
  const prefix = resolvePrefixTemplate(awsConfig?.parameterPrefix);
  const kmsKeyId = awsConfig?.kmsKeyId;
  const retryOptions = { ...(retry ?? {}), ...(awsConfig?.retry ?? {}) };

  const limiter = createAwsLimiter(
    { ...tokenStoreAwsRateLimitDefaults['aws-parameter'], ...awsConfig?.rateLimit },
    retryOptions,
  );
  const client = new SSMClient({ region, maxAttempts: 1 });

  const toToken = (record: TokenRecordPayload) => {
    const envelope = toTokenDataEnvelope(record);
    return {
      userId: envelope.userId,
      identifier: envelope.identifier,
      type: envelope.type,
      token: envelope.token,
      createdAt: envelope.createdAt,
      expiresAt: envelope.expiresAt,
      metadata: envelope.metadata,
    } as unknown as import('@librechat/data-schemas').IToken;
  };

  const loadRecord = async (query: TokenQuery) => {
    if (!query.userId || typeof query.identifier !== 'string') {
      return null;
    }

    const name = buildResourceName(prefix, String(query.userId), query.identifier);

    try {
      const response = await limiter.read(() =>
        client.send(new GetParameterCommand({ Name: name, WithDecryption: true })),
      );

      if (!response.Parameter?.Value) {
        return null;
      }

      const record = JSON.parse(response.Parameter.Value) as TokenRecordPayload;
      return matchesTokenQuery(record, query) ? record : null;
    } catch (error) {
      const message = (error as Error)?.name || '';
      if (message === 'ParameterNotFound') {
        return null;
      }
      logger.error(`[ParameterStore] Failed to load token ${name}`, error);
      throw error;
    }
  };

  const createToken: MCPTokenMethods['createToken'] = async (tokenData) => {
    if (!tokenData.identifier) {
      throw new Error('ParameterStore token creation requires an identifier');
    }

    const createdAt = new Date();
    const expiresAt = new Date(createdAt.getTime() + tokenData.expiresIn * 1000);
    const encrypted = extractEncryptedFlag(tokenData.metadata);
    const record = toTokenRecordPayload(tokenData, createdAt, expiresAt, encrypted);
    const name = buildResourceName(prefix, String(tokenData.userId), tokenData.identifier);

    const payload = JSON.stringify(record);
    const tier = Buffer.byteLength(payload, 'utf8') > 4096 ? 'Advanced' : undefined;

    try {
      await limiter.write(() =>
        client.send(
          new PutParameterCommand({
            Name: name,
            Type: ACCESS_TYPE,
            Overwrite: false,
            KeyId: kmsKeyId,
            Value: payload,
            Tier: tier,
          }),
        ),
      );
    } catch (error) {
      if ((error as Error).name === 'ParameterAlreadyExists') {
        throw new Error('An OAuth credential already exists at this parameter');
      }
      throw error;
    }

    return toToken(record);
  };

  const updateToken: MCPTokenMethods['updateToken'] = async (query, updateData) => {
    const record = await loadRecord(query);
    if (!record) {
      return null;
    }

    const encrypted = extractEncryptedFlag(
      updateData.metadata ?? objectToMetadataMap(record.metadata),
    );

    const expiresIn =
      'expiresIn' in updateData ? (updateData as { expiresIn?: number }).expiresIn : undefined;
    const expiresAt =
      (updateData.expiresAt as Date | undefined)?.toISOString() ??
      (expiresIn != null
        ? new Date(Date.now() + expiresIn * 1000).toISOString()
        : record.expiresAt);

    const mergedRecord: TokenRecordPayload = {
      userId: record.userId,
      identifier: updateData.identifier ?? record.identifier,
      type: updateData.type ?? record.type,
      token: updateData.token ?? record.token,
      createdAt: record.createdAt,
      expiresAt,
      metadata: {
        ...(metadataToObject(updateData.metadata) ?? record.metadata ?? {}),
        encrypted,
      },
      encrypted,
    };

    const name = buildResourceName(
      prefix,
      record.userId,
      mergedRecord.identifier ?? record.identifier!,
    );

    const payload = JSON.stringify(mergedRecord);
    const tier = Buffer.byteLength(payload, 'utf8') > 4096 ? 'Advanced' : undefined;

    await limiter.write(() =>
      client.send(
        new PutParameterCommand({
          Name: name,
          Type: ACCESS_TYPE,
          Overwrite: true,
          KeyId: kmsKeyId,
          Value: payload,
          Tier: tier,
        }),
      ),
    );

    return toToken(mergedRecord);
  };

  const findToken: MCPTokenMethods['findToken'] = async (query) => {
    const record = await loadRecord(query);
    return record ? toToken(record) : null;
  };

  const deleteTokens: MCPTokenMethods['deleteTokens'] = async (query) => {
    if (!query) {
      return { deletedCount: 0 };
    }

    const targets: string[] = [];

    if (query.identifier instanceof RegExp) {
      logger.warn('[ParameterStore] deleteTokens does not support RegExp identifiers.');
      return { deletedCount: 0 };
    }

    if (typeof query.identifier === 'string' && query.userId) {
      if (!(await loadRecord(query))) {
        return { deletedCount: 0 };
      }
      targets.push(buildResourceName(prefix, String(query.userId), query.identifier));
    } else if (query.userId) {
      const userPath = `${prefix}/${sanitizeSegment(String(query.userId))}`;
      let nextToken: string | undefined = undefined;
      do {
        const response = await limiter.read(() =>
          client.send(
            new GetParametersByPathCommand({
              Path: userPath,
              Recursive: true,
              WithDecryption: true,
              NextToken: nextToken,
            }),
          ),
        );
        (response.Parameters ?? []).forEach((param: Parameter) => {
          if (
            param.Name &&
            param.Value &&
            matchesTokenQuery(JSON.parse(param.Value) as TokenRecordPayload, query)
          ) {
            targets.push(param.Name);
          }
        });
        nextToken = response.NextToken;
      } while (nextToken);
    }

    let count = 0;
    for (const name of targets) {
      const deleted = await limiter.write(async () => {
        try {
          await client.send(new DeleteParameterCommand({ Name: name }));
          return true;
        } catch (error) {
          if ((error as Error).name === 'ParameterNotFound') {
            return false;
          }
          throw error;
        }
      });
      if (deleted) {
        count++;
      }
    }

    return { deletedCount: count };
  };

  /** Names only: listing never decrypts a token. */
  const listTokenUserIds: MCPTokenStore['listTokenUserIds'] = async (identifiers) => {
    const identifierPaths = new Set(identifiers.map(toIdentifierPath));
    if (identifierPaths.size === 0) {
      return [];
    }
    const userIds = new Set<string>();
    let nextToken: string | undefined = undefined;
    do {
      const response = await limiter.read(() =>
        client.send(
          new GetParametersByPathCommand({
            Path: prefix,
            Recursive: true,
            WithDecryption: false,
            NextToken: nextToken,
          }),
        ),
      );
      for (const param of response.Parameters ?? []) {
        const userId = parseResourceOwner(param.Name, prefix, identifierPaths);
        if (userId) {
          userIds.add(userId);
        }
      }
      nextToken = response.NextToken;
    } while (nextToken);
    return [...userIds];
  };

  return {
    createToken,
    updateToken,
    findToken,
    deleteTokens,
    listTokenUserIds,
  } as MCPTokenStore;
}
