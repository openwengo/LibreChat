import { setTimeout as sleep } from 'timers/promises';
import { AwsRateLimitExceededError, createAwsLimiter } from './limiter';

const awsError = (name: string, extra: object = {}): Error =>
  Object.assign(new Error(name), { name, ...extra });

const failingTimes = (times: number, error: Error) => {
  let calls = 0;
  return jest.fn(async () => {
    calls++;
    if (calls <= times) {
      throw error;
    }
    return 'ok';
  });
};

describe('createAwsLimiter', () => {
  it('spaces calls of one kind so no second exceeds the cap', async () => {
    const limiter = createAwsLimiter({ readsPerSecond: 20 });
    const starts: number[] = [];
    await Promise.all(
      Array.from({ length: 4 }, () => limiter.read(async () => starts.push(Date.now()))),
    );
    starts.forEach((start, i) => expect(start - starts[0]).toBeGreaterThanOrEqual(i * 50 - 2));
  });

  it('caps reads and writes independently', async () => {
    const limiter = createAwsLimiter({ readsPerSecond: 1, writesPerSecond: 1, maxWaitMs: 0 });
    await expect(limiter.read(async () => 'read')).resolves.toBe('read');
    await expect(limiter.write(async () => 'write')).resolves.toBe('write');
    await expect(limiter.read(async () => 'again')).rejects.toBeInstanceOf(
      AwsRateLimitExceededError,
    );
  });

  it('fails fast without running or reserving a call past maxWaitMs', async () => {
    const limiter = createAwsLimiter({ readsPerSecond: 10, maxWaitMs: 0 });
    const operation = jest.fn(async () => 'ok');
    await limiter.read(operation);
    await expect(limiter.read(operation)).rejects.toBeInstanceOf(AwsRateLimitExceededError);
    expect(operation).toHaveBeenCalledTimes(1);
    await sleep(110);
    await expect(limiter.read(operation)).resolves.toBe('ok');
  });

  it('does not retry errors that another attempt cannot fix', async () => {
    const limiter = createAwsLimiter({}, { maxAttempts: 3, backoffMs: 0 });
    for (const name of ['ParameterNotFound', 'ResourceNotFoundException', 'AccessDenied']) {
      const operation = failingTimes(1, awsError(name, { $metadata: { httpStatusCode: 400 } }));
      await expect(limiter.read(operation)).rejects.toThrow(name);
      expect(operation).toHaveBeenCalledTimes(1);
    }
  });

  it.each([
    ['throttling', awsError('ThrottlingException', { $metadata: { httpStatusCode: 400 } })],
    ['server', awsError('InternalServerError', { $metadata: { httpStatusCode: 500 } })],
    ['network', Object.assign(awsError('Error'), { code: 'ECONNRESET' })],
  ])('retries %s errors up to maxAttempts', async (_kind, error) => {
    const limiter = createAwsLimiter({}, { maxAttempts: 3, backoffMs: 0 });
    const recovers = failingTimes(2, error);
    await expect(limiter.write(recovers)).resolves.toBe('ok');
    expect(recovers).toHaveBeenCalledTimes(3);

    const persists = failingTimes(3, error);
    await expect(limiter.write(persists)).rejects.toBe(error);
    expect(persists).toHaveBeenCalledTimes(3);
  });

  it('makes each retry wait for its own slot', async () => {
    const limiter = createAwsLimiter({ writesPerSecond: 10 }, { maxAttempts: 2, backoffMs: 0 });
    const startedAt = Date.now();
    await limiter.write(failingTimes(1, awsError('ThrottlingException')));
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(98);
  });
});
