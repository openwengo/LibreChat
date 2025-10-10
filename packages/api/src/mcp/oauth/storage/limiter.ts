import { setTimeout as sleep } from 'timers/promises';
import {
  isServerError,
  isTransientError,
  isThrottlingError,
} from '@smithy/service-error-classification';
import type { TAwsTokenStoreRateLimit } from 'librechat-data-provider';
import type { RetryOptions } from './types';

const DEFAULT_RETRY_ATTEMPTS = 3;
const DEFAULT_RETRY_BACKOFF = 200;

export type AwsRequestKind = 'read' | 'write';

type AwsCall = <T>(operation: () => Promise<T>) => Promise<T>;

export interface AwsLimiter {
  read: AwsCall;
  write: AwsCall;
}

export class AwsRateLimitExceededError extends Error {
  constructor(kind: AwsRequestKind, waitMs: number) {
    super(`AWS token store ${kind} queue would delay this call by ${Math.ceil(waitMs)}ms`);
    this.name = 'AwsRateLimitExceededError';
  }
}

type SdkError = Parameters<typeof isThrottlingError>[0];

function isRetryable(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  const sdkError = error as SdkError;
  return isThrottlingError(sdkError) || isTransientError(sdkError) || isServerError(sdkError);
}

/** Reserves evenly spaced start times, so no one-second window exceeds `perSecond` calls. */
function createPacer(
  kind: AwsRequestKind,
  perSecond: number | undefined,
  maxWaitMs: number | undefined,
): () => Promise<void> {
  if (!perSecond) {
    return () => Promise.resolve();
  }
  const intervalMs = 1000 / perSecond;
  let nextStart = 0;
  return async () => {
    const now = Date.now();
    const start = Math.max(now, nextStart);
    const waitMs = start - now;
    if (maxWaitMs !== undefined && waitMs > maxWaitMs) {
      throw new AwsRateLimitExceededError(kind, waitMs);
    }
    nextStart = start + intervalMs;
    if (waitMs > 0) {
      await sleep(waitMs);
    }
  };
}

/**
 * Runs AWS calls under per-kind rate caps. Only throttling, transient and server errors are
 * retried, and each retry waits for its own slot, so retries cannot push past the cap.
 */
export function createAwsLimiter(
  limits: TAwsTokenStoreRateLimit = {},
  retry: RetryOptions = {},
): AwsLimiter {
  const maxAttempts = retry.maxAttempts ?? DEFAULT_RETRY_ATTEMPTS;
  const backoffMs = retry.backoffMs ?? DEFAULT_RETRY_BACKOFF;

  const paced =
    (pace: () => Promise<void>): AwsCall =>
    async (operation) => {
      for (let attempt = 1; ; attempt++) {
        await pace();
        try {
          return await operation();
        } catch (error) {
          if (attempt >= maxAttempts || !isRetryable(error)) {
            throw error;
          }
          await sleep(backoffMs * attempt);
        }
      }
    };

  return {
    read: paced(createPacer('read', limits.readsPerSecond, limits.maxWaitMs)),
    write: paced(createPacer('write', limits.writesPerSecond, limits.maxWaitMs)),
  };
}
