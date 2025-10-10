import { Keyv } from 'keyv';
import {
  SSMClient,
  GetParameterCommand,
  PutParameterCommand,
  DeleteParameterCommand,
  GetParametersByPathCommand,
} from '@aws-sdk/client-ssm';
import {
  SecretsManagerClient,
  CreateSecretCommand,
  GetSecretValueCommand,
  PutSecretValueCommand,
  DeleteSecretCommand,
  ListSecretsCommand,
} from '@aws-sdk/client-secrets-manager';
import type { TAwsTokenStoreConfig } from 'librechat-data-provider';
import type { MCPTokenStore } from './types';
import { configureTokenStore } from '../tokenStoreFactory';
import { FlowStateManager } from '~/flow/manager';
import { MCPTokenStorage } from '../tokens';

const defaultMethods: MCPTokenStore = {
  findToken: jest.fn(),
  createToken: jest.fn(),
  updateToken: jest.fn(),
  deleteTokens: jest.fn(),
  listTokenUserIds: jest.fn(),
};
const missing = (name: string): Error => Object.assign(new Error(name), { name });
const READS = new Set([
  'GetParameterCommand',
  'GetParametersByPathCommand',
  'GetSecretValueCommand',
  'ListSecretsCommand',
]);

describe.each(['aws-parameter', 'aws-secrets'] as const)('%s OAuth storage', (backend) => {
  const records = new Map<string, string>();
  let methods: MCPTokenStore;
  let secondClient: MCPTokenStore;
  let send: jest.SpyInstance;
  let storeWith: (aws: TAwsTokenStoreConfig) => MCPTokenStore;
  const userId = '012345678901234567890123';
  const query = { userId, identifier: 'mcp:server', type: 'mcp_oauth' };
  const data = {
    ...query,
    token: 'first-token',
    expiresIn: 60,
    metadata: { credential_set_id: 'generation-1', encrypted: false },
  };
  const previousNamespace = process.env.MCP_OAUTH_NAMESPACE;

  beforeEach(() => {
    records.clear();
    process.env.MCP_OAUTH_NAMESPACE = 'test-deployment';
    const ssmSend = jest.spyOn(SSMClient.prototype, 'send').mockImplementation(async (command) => {
      if (command instanceof GetParameterCommand) {
        const value = records.get(command.input.Name!);
        if (!value) throw missing('ParameterNotFound');
        return { Parameter: { Name: command.input.Name, Value: value } };
      }
      if (command instanceof PutParameterCommand) {
        if (!command.input.Overwrite && records.has(command.input.Name!))
          throw missing('ParameterAlreadyExists');
        records.set(command.input.Name!, command.input.Value!);
        return {};
      }
      if (command instanceof DeleteParameterCommand) {
        if (!records.delete(command.input.Name!)) throw missing('ParameterNotFound');
        return {};
      }
      if (command instanceof GetParametersByPathCommand) {
        return {
          Parameters: [...records]
            .filter(([name]) => name.startsWith(command.input.Path!))
            .map(([Name, Value]) => ({ Name, Value })),
        };
      }
      throw new Error('Unexpected SSM command');
    });
    const secretsSend = jest.spyOn(SecretsManagerClient.prototype, 'send');
    secretsSend.mockImplementation(async (command) => {
      if (command instanceof GetSecretValueCommand) {
        const value = records.get(command.input.SecretId!);
        if (!value) throw missing('ResourceNotFoundException');
        return { SecretString: value };
      }
      if (command instanceof CreateSecretCommand) {
        if (records.has(command.input.Name!)) throw missing('ResourceExistsException');
        records.set(command.input.Name!, command.input.SecretString!);
        return {};
      }
      if (command instanceof PutSecretValueCommand) {
        records.set(command.input.SecretId!, command.input.SecretString!);
        return {};
      }
      if (command instanceof DeleteSecretCommand) {
        if (!records.delete(command.input.SecretId!)) throw missing('ResourceNotFoundException');
        return {};
      }
      if (command instanceof ListSecretsCommand)
        return { SecretList: [...records.keys()].map((Name) => ({ Name })) };
      throw new Error('Unexpected Secrets Manager command');
    });
    send = backend === 'aws-parameter' ? ssmSend : secretsSend;
    const manager = new FlowStateManager(new Keyv({ namespace: `aws-test-${backend}` }));
    storeWith = (aws) =>
      configureTokenStore({
        config: { backend, encryptBeforeStore: false, aws },
        defaultMethods,
        acquireLease: manager.acquireLease.bind(manager),
      });
    methods = storeWith({ retry: { maxAttempts: 1 } });
    secondClient = storeWith({ retry: { maxAttempts: 1 } });
  });

  const sent = () => {
    const names = send.mock.calls.map(([command]) => (command as object).constructor.name);
    return {
      reads: names.filter((name) => READS.has(name)).length,
      writes: names.filter((name) => !READS.has(name)).length,
    };
  };

  afterEach(() => {
    jest.restoreAllMocks();
    MCPTokenStorage.setEncryptionPreference(true);
    if (previousNamespace === undefined) delete process.env.MCP_OAUTH_NAMESPACE;
    else process.env.MCP_OAUTH_NAMESPACE = previousNamespace;
  });

  it('preserves deployment paths and the credential generation', async () => {
    await methods.createToken(data);
    expect([...records.keys()][0]).toContain('/mcp/test-deployment/server');
    expect((await methods.findToken(query))?.metadata?.get('credential_set_id')).toBe(
      'generation-1',
    );
  });

  it('rejects stale updates and deletes without touching a newer credential', async () => {
    await methods.createToken(data);
    expect(
      await methods.updateToken({ ...query, metadataCredentialSetId: 'old' }, { token: 'bad' }),
    ).toBeNull();
    expect(await methods.deleteTokens({ ...query, token: 'old-token' })).toEqual({
      deletedCount: 0,
    });
    expect(await methods.deleteTokens({ ...query, metadataCredentialSetId: 'old' })).toEqual({
      deletedCount: 0,
    });
    expect((await methods.findToken(query))?.token).toBe(data.token);
  });

  it('allows only one concurrent writer to replace the same generation', async () => {
    await methods.createToken(data);
    const expected = { ...query, token: data.token, metadataCredentialSetId: 'generation-1' };
    const results = await Promise.all([
      methods.updateToken(expected, {
        token: 'second',
        metadata: { credential_set_id: 'generation-2' },
      }),
      secondClient.updateToken(expected, {
        token: 'third',
        metadata: { credential_set_id: 'generation-3' },
      }),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it('replaces metadata exactly when a failed write is rolled back', async () => {
    await methods.createToken(data);
    await methods.updateToken(query, { metadata: { encrypted: false, marker: 'temporary' } });
    const result = await methods.updateToken(query, { metadata: data.metadata });
    expect(result?.metadata?.has('marker')).toBe(false);
  });

  it('does not overwrite an existing record on create', async () => {
    await methods.createToken(data);
    await expect(secondClient.createToken({ ...data, token: 'replacement' })).rejects.toThrow();
    expect((await methods.findToken(query))?.token).toBe(data.token);
  });

  it('purges only the requested user and returns zero when repeated', async () => {
    await methods.createToken(data);
    await methods.createToken({ ...data, identifier: 'mcp:other' });
    await methods.createToken({ ...data, userId: `${userId}4` });
    expect(await methods.deleteTokens({ userId })).toEqual({ deletedCount: 2 });
    expect(await methods.deleteTokens({ userId })).toEqual({ deletedCount: 0 });
    expect(records.size).toBe(1);
  });

  it("lists a server's credential owners in this deployment from names alone", async () => {
    await methods.createToken(data);
    await methods.createToken({
      ...data,
      identifier: 'mcp:server:refresh',
      type: 'mcp_oauth_refresh',
    });
    await methods.createToken({ ...data, userId: `${userId}4` });
    await methods.createToken({ ...data, userId: `${userId}5`, identifier: 'mcp:other' });
    process.env.MCP_OAUTH_NAMESPACE = 'other-deployment';
    await storeWith({}).createToken({ ...data, userId: `${userId}6` });
    send.mockClear();

    const owners = await methods.listTokenUserIds(['mcp:server', 'mcp:server:refresh']);

    expect(owners.sort()).toEqual([userId, `${userId}4`]);
    expect(sent()).toEqual({ reads: 1, writes: 0 });
    const [[command]] = send.mock.calls;
    expect(command).toBeInstanceOf(
      backend === 'aws-parameter' ? GetParametersByPathCommand : ListSecretsCommand,
    );
    if (command instanceof GetParametersByPathCommand) {
      expect(command.input.WithDecryption).toBe(false);
    }
  });

  it('spends a single read on a missing credential', async () => {
    const store = storeWith({ retry: { maxAttempts: 3, backoffMs: 0 } });
    expect(await store.findToken({ ...query, identifier: 'mcp:absent' })).toBeNull();
    expect(sent()).toEqual({ reads: 1, writes: 0 });
  });

  it('creates and updates a credential with one write each and no extra reads', async () => {
    await methods.createToken(data);
    expect(sent()).toEqual({ reads: 0, writes: 1 });
    send.mockClear();
    await methods.updateToken(query, { token: 'second' });
    expect(sent()).toEqual({ reads: 1, writes: 1 });
    expect((await methods.findToken(query))?.token).toBe('second');
  });

  it('retries a throttled read and returns the stored credential', async () => {
    const store = storeWith({ retry: { maxAttempts: 2, backoffMs: 0 } });
    await store.createToken(data);
    send.mockClear();
    send.mockRejectedValueOnce(
      Object.assign(new Error('Rate exceeded'), {
        name: 'ThrottlingException',
        $metadata: { httpStatusCode: 400 },
      }),
    );
    expect((await store.findToken(query))?.token).toBe(data.token);
    expect(sent()).toEqual({ reads: 2, writes: 0 });
  });

  it('paces reads to the configured rate', async () => {
    const store = storeWith({ rateLimit: { readsPerSecond: 20 } });
    await store.createToken(data);
    const startedAt = Date.now();
    await Promise.all([store.findToken(query), store.findToken(query), store.findToken(query)]);
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(95);
  });

  it('fails a read fast instead of queueing past maxWaitMs', async () => {
    const store = storeWith({ rateLimit: { readsPerSecond: 1, maxWaitMs: 0 } });
    await store.createToken(data);
    const results = await Promise.allSettled([store.findToken(query), store.findToken(query)]);
    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(results.find((result) => result.status === 'rejected')).toMatchObject({
      reason: { name: 'AwsRateLimitExceededError' },
    });
    expect(sent().reads).toBe(1);
  });
});
