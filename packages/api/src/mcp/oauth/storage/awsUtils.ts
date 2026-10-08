import type { TokenCreateData } from '@librechat/data-schemas';
import type { TokenRecordPayload, TokenDataEnvelope } from './types';

export function sanitizeSegment(segment: string): string {
  if (!segment) {
    return '_';
  }
  return segment.replace(/[^a-zA-Z0-9_.-]/g, '_');
}

export function resolvePrefixTemplate(prefix?: string): string {
  const template = prefix && prefix.trim().length > 0 ? prefix : '/librechat/{env}/mcp';
  const env = process.env.LIBRECHAT_ENV || process.env.NODE_ENV || 'production';
  return template.replace('{env}', sanitizeSegment(env));
}

function toResourceRoot(prefix: string): string {
  return prefix.endsWith('/') ? prefix.slice(0, -1) : prefix;
}

/** The path an identifier occupies under a user's segment, e.g. `mcp:ns:server` → `mcp/ns/server`. */
export function toIdentifierPath(identifier: string): string {
  return identifier.split(':').map(sanitizeSegment).join('/');
}

export function buildResourceName(prefix: string, userId: string, identifier: string): string {
  return `${toResourceRoot(prefix)}/${sanitizeSegment(userId)}/${toIdentifierPath(identifier)}`;
}

/** The user segment of a resource stored under one of `identifierPaths`, if `name` is one. */
export function parseResourceOwner(
  name: string | undefined,
  prefix: string,
  identifierPaths: ReadonlySet<string>,
): string | undefined {
  const root = `${toResourceRoot(prefix)}/`;
  if (!name?.startsWith(root)) {
    return undefined;
  }
  const rest = name.slice(root.length);
  const separator = rest.indexOf('/');
  if (separator <= 0 || !identifierPaths.has(rest.slice(separator + 1))) {
    return undefined;
  }
  return rest.slice(0, separator);
}

export function extractEncryptedFlag(
  metadata?: Map<string, unknown> | Record<string, unknown> | null,
  fallback = true,
): boolean {
  if (!metadata) {
    return fallback;
  }

  if (metadata instanceof Map) {
    const value = metadata.get('encrypted');
    if (typeof value === 'boolean') {
      return value;
    }
    if (typeof value === 'string') {
      return value === 'true';
    }
    return fallback;
  }

  if (typeof metadata === 'object' && metadata !== null) {
    const value = (metadata as Record<string, unknown>).encrypted;
    if (typeof value === 'boolean') {
      return value;
    }
    if (typeof value === 'string') {
      return value === 'true';
    }
  }

  return fallback;
}

export function metadataToObject(
  metadata?: Map<string, unknown> | Record<string, unknown> | null,
): Record<string, unknown> | undefined {
  if (!metadata) {
    return undefined;
  }

  if (metadata instanceof Map) {
    return Object.fromEntries(metadata.entries());
  }

  if (typeof metadata === 'object') {
    return { ...metadata };
  }

  return undefined;
}

export function objectToMetadataMap(
  metadata?: Record<string, unknown>,
): Map<string, unknown> | undefined {
  if (!metadata) {
    return undefined;
  }
  return new Map(Object.entries(metadata));
}

export function toTokenRecordPayload(
  token: TokenCreateData,
  createdAt: Date,
  expiresAt: Date,
  encrypted: boolean,
): TokenRecordPayload {
  const metadata = metadataToObject(token.metadata) ?? {};
  metadata.encrypted = encrypted;

  return {
    userId: String(token.userId),
    identifier: token.identifier,
    type: token.type,
    token: token.token,
    createdAt: createdAt.toISOString(),
    expiresAt: expiresAt.toISOString(),
    metadata,
    encrypted,
  };
}

export function toTokenDataEnvelope(record: TokenRecordPayload): TokenDataEnvelope {
  return {
    userId: record.userId,
    identifier: record.identifier,
    type: record.type,
    token: record.token,
    createdAt: new Date(record.createdAt),
    expiresAt: new Date(record.expiresAt),
    metadata: objectToMetadataMap(record.metadata),
  };
}

export function mergeUpdate(
  existing: TokenRecordPayload,
  update: Partial<TokenRecordPayload> & {
    token?: string;
    expiresAt?: Date | string;
    metadata?: Map<string, unknown> | Record<string, unknown>;
    encrypted?: boolean;
  },
): TokenRecordPayload {
  const metadata = metadataToObject(update.metadata) ?? existing.metadata ?? undefined;
  const metadataEncryptedValue =
    metadata && typeof metadata === 'object' && 'encrypted' in metadata
      ? (metadata as Record<string, unknown>).encrypted
      : undefined;
  const encrypted =
    update.encrypted ??
    existing.encrypted ??
    (metadataEncryptedValue !== undefined
      ? metadataEncryptedValue === true || metadataEncryptedValue === 'true'
      : true);

  let resolvedExpiresAt: string;
  const expiresAtCandidate = update.expiresAt as unknown;
  if (expiresAtCandidate instanceof Date) {
    resolvedExpiresAt = expiresAtCandidate.toISOString();
  } else if (typeof expiresAtCandidate === 'string') {
    resolvedExpiresAt = expiresAtCandidate;
  } else {
    resolvedExpiresAt = existing.expiresAt;
  }

  return {
    userId: existing.userId,
    identifier: update.identifier ?? existing.identifier,
    type: update.type ?? existing.type,
    token: update.token ?? existing.token,
    createdAt: existing.createdAt,
    expiresAt: resolvedExpiresAt,
    metadata,
    encrypted,
  };
}
