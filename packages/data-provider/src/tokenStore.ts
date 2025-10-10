import { z } from 'zod';

export const tokenStoreBackendEnum = z.enum(['mongo', 'aws-parameter', 'aws-secrets']);

export type TokenStoreBackend = z.infer<typeof tokenStoreBackendEnum>;

export const tokenStoreAwsRetrySchema = z
  .object({
    maxAttempts: z.number().int().positive().default(3),
    backoffMs: z.number().int().nonnegative().default(200),
  })
  .partial();

/** Per-process caps on AWS calls; every attempt, retries included, counts against them. */
export const tokenStoreAwsRateLimitSchema = z
  .object({
    readsPerSecond: z.number().positive(),
    writesPerSecond: z.number().positive(),
    /** A call whose turn is further away than this fails instead of queueing. */
    maxWaitMs: z.number().int().nonnegative(),
  })
  .partial();

export type TAwsTokenStoreRateLimit = z.infer<typeof tokenStoreAwsRateLimitSchema>;

/**
 * Defaults match each service's standard-throughput quotas for one account and region, so a single
 * replica never queues work AWS would have accepted. Divide them across replicas sharing an account.
 */
export const tokenStoreAwsRateLimitDefaults: Record<
  Exclude<TokenStoreBackend, 'mongo'>,
  TAwsTokenStoreRateLimit
> = {
  'aws-parameter': { readsPerSecond: 40, writesPerSecond: 3, maxWaitMs: 10_000 },
  'aws-secrets': { writesPerSecond: 50, maxWaitMs: 10_000 },
};

export const tokenStoreAwsSchema = z
  .object({
    region: z.string().optional(),
    kmsKeyId: z.string().optional(),
    parameterPrefix: z.string().default('/librechat/{env}/mcp'),
    secretPrefix: z.string().default('/librechat/{env}/mcp'),
    retry: tokenStoreAwsRetrySchema.optional(),
    rateLimit: tokenStoreAwsRateLimitSchema.optional(),
  })
  .partial();

export type TAwsTokenStoreConfig = z.infer<typeof tokenStoreAwsSchema>;

export const tokenStoreConfigSchema = z.object({
  backend: tokenStoreBackendEnum.default('mongo'),
  encryptBeforeStore: z.boolean().default(true),
  aws: tokenStoreAwsSchema.optional(),
});

export type TTokenStoreConfig = z.infer<typeof tokenStoreConfigSchema>;

export const authConfigSchema = z.object({
  tokenStore: tokenStoreConfigSchema.optional(),
});

export type TAuthConfig = z.infer<typeof authConfigSchema>;
