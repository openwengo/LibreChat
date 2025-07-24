import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { Request, Response } from 'express';
import type { ServerSentEvent } from '~/types/events';
import {
  ElicitationRegistry,
  createToolCallElicitation,
  isHeadlessElicitationRun,
  markHeadlessElicitations,
  createElicitationResponseHandler,
} from '../elicitation';
import { MCPConnection } from '../connection';

const request = {
  message: 'Choose a city',
  requestedSchema: {
    type: 'object' as const,
    properties: { city: { type: 'string' as const } },
    required: ['city'],
  },
};

async function connect() {
  const connection = new MCPConnection({
    serverName: 'forms',
    serverConfig: { type: 'streamable-http', url: 'https://example.test/mcp' },
  });
  const server = new Server({ name: 'forms', version: '1.0.0' }, { capabilities: {} });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  connection['subscribeToElicitations']();
  await Promise.all([
    server.connect(serverTransport),
    connection['client'].connect(clientTransport),
  ]);
  return {
    connection,
    server,
    close: () => Promise.all([connection['client'].close(), server.close()]),
  };
}

function createStream(registry: ElicitationRegistry, userId: string, toolCallId: string) {
  const frames: ServerSentEvent[] = [];
  let open: (elicitationId: string) => void = () => {};
  const opened = new Promise<string>((resolve) => {
    open = resolve;
  });
  const handler = createToolCallElicitation({
    registry,
    jobs: {
      emitChunk: async (_streamId, frame) => {
        frames.push(frame);
        if ('type' in frame && frame.type === 'elicitation_created') {
          open(frame.elicitationData.id);
        }
      },
    },
    streamId: `stream-${toolCallId}`,
    jobCreatedAt: 1,
    userId,
    serverName: 'forms',
    toolCallId,
    headless: false,
  });
  if (!handler) {
    throw new Error('Expected an interactive elicitation handler');
  }
  return { frames, opened, handler };
}

describe('MCP elicitation routing', () => {
  let session: Awaited<ReturnType<typeof connect>>;
  let registry: ElicitationRegistry;

  beforeEach(async () => {
    registry = new ElicitationRegistry();
    session = await connect();
  });

  afterEach(async () => {
    await session.close();
  });

  it("publishes a server's elicitation to the calling stream and returns the user's answer", async () => {
    const stream = createStream(registry, 'user-1', 'tool-1');
    const release = session.connection.registerElicitationTarget('user-1', stream.handler);

    const answer = session.server.elicitInput(request);
    const elicitationId = await stream.opened;

    expect(stream.frames[0]).toMatchObject({
      type: 'elicitation_created',
      elicitationData: { userId: 'user-1', serverName: 'forms', tool_call_id: 'tool-1', request },
    });
    expect(registry.respond(elicitationId, 'user-2', { action: 'accept' })).toBe('forbidden');
    expect(
      registry.respond(elicitationId, 'user-1', { action: 'accept', content: { city: 'Paris' } }),
    ).toBe('answered');
    await expect(answer).resolves.toEqual({ action: 'accept', content: { city: 'Paris' } });
    expect(stream.frames[1]).toEqual({ type: 'elicitation_closed', elicitationId });
    expect(registry.size).toBe(0);
    release();
  });

  it('never guesses between calls from different users on a shared connection', async () => {
    const first = createStream(registry, 'user-1', 'tool-1');
    const second = createStream(registry, 'user-2', 'tool-2');
    const releaseFirst = session.connection.registerElicitationTarget('user-1', first.handler);
    const releaseSecond = session.connection.registerElicitationTarget('user-2', second.handler);

    await expect(session.server.elicitInput(request)).resolves.toEqual({ action: 'cancel' });

    expect(first.frames).toEqual([]);
    expect(second.frames).toEqual([]);
    releaseFirst();
    releaseSecond();
  });

  it('shows concurrent calls of one user the elicitation on the latest call', async () => {
    const first = createStream(registry, 'user-1', 'tool-1');
    const second = createStream(registry, 'user-1', 'tool-2');
    const releaseFirst = session.connection.registerElicitationTarget('user-1', first.handler);
    const releaseSecond = session.connection.registerElicitationTarget('user-1', second.handler);

    const answer = session.server.elicitInput(request);
    const elicitationId = await second.opened;
    registry.respond(elicitationId, 'user-1', { action: 'decline' });

    await expect(answer).resolves.toEqual({ action: 'decline' });
    expect(first.frames).toEqual([]);
    releaseFirst();
    releaseSecond();
  });

  it('cancels an elicitation no interactive call can show', async () => {
    await expect(session.server.elicitInput(request)).resolves.toEqual({ action: 'cancel' });
  });

  it('cancels and closes a pending form when its tool call ends', async () => {
    const stream = createStream(registry, 'user-1', 'tool-1');
    const release = session.connection.registerElicitationTarget('user-1', stream.handler);

    const answer = session.server.elicitInput(request);
    const elicitationId = await stream.opened;
    release();

    await expect(answer).resolves.toEqual({ action: 'cancel' });
    expect(stream.frames[1]).toEqual({ type: 'elicitation_closed', elicitationId });
    expect(registry.respond(elicitationId, 'user-1', { action: 'accept' })).toBe('not_found');
  });
});

describe('createToolCallElicitation', () => {
  const base = {
    registry: new ElicitationRegistry(),
    jobs: { emitChunk: jest.fn() },
    streamId: 'stream-1',
    userId: 'user-1',
    serverName: 'forms',
    toolCallId: 'tool-1',
    headless: false,
  };

  it.each([
    ['a headless run', { headless: true }],
    ['a non-streaming request', { streamId: null }],
    ['a call without a card', { toolCallId: undefined }],
    ['an anonymous call', { userId: undefined }],
  ])('gives %s no elicitation handler', (_case, override) => {
    expect(createToolCallElicitation({ ...base, ...override })).toBeUndefined();
  });
});

describe('markHeadlessElicitations', () => {
  it('marks a triggered run acting for a subject, fresh or resumed, and nothing else', () => {
    const scheduled = {};
    const subscribed = {};
    const queued = {};
    const remote = {};
    const chat = {};
    markHeadlessElicitations(scheduled, {
      source: {
        type: 'trigger',
        subject: { kind: 'schedule', id: 's-1' },
        manual: false,
        resumed: true,
      },
    });
    markHeadlessElicitations(subscribed, {
      source: {
        type: 'trigger',
        subject: { kind: 'subscription', id: 'sub-1' },
        manual: false,
        resumed: false,
      },
    });
    markHeadlessElicitations(queued, {
      source: { type: 'trigger', manual: false, resumed: false },
    });
    markHeadlessElicitations(remote, {
      source: { type: 'remote_api', protocol: 'responses', background: true },
    });
    markHeadlessElicitations(chat, undefined);
    markHeadlessElicitations(undefined, {
      source: {
        type: 'trigger',
        subject: { kind: 'schedule', id: 's-1' },
        manual: false,
        resumed: true,
      },
    });

    expect(isHeadlessElicitationRun(scheduled)).toBe(true);
    expect(isHeadlessElicitationRun(subscribed)).toBe(true);
    expect(isHeadlessElicitationRun(queued)).toBe(false);
    expect(isHeadlessElicitationRun(remote)).toBe(false);
    expect(isHeadlessElicitationRun(chat)).toBe(false);
    expect(isHeadlessElicitationRun(undefined)).toBe(false);
    expect(isHeadlessElicitationRun(null)).toBe(false);
  });
});

describe('createElicitationResponseHandler', () => {
  function respond(body: unknown, id = 'missing', userId: string | null = 'user-1') {
    const res = { status: jest.fn(), json: jest.fn() };
    res.status.mockReturnValue(res);
    createElicitationResponseHandler(new ElicitationRegistry())(
      { params: { id }, body, user: userId ? { id: userId } : undefined } as unknown as Request,
      res as unknown as Response,
      jest.fn(),
    );
    return res;
  }

  it('rejects an unknown action before looking the elicitation up', () => {
    expect(respond({ action: 'maybe' }).status).toHaveBeenCalledWith(400);
  });

  it('reports an elicitation that is no longer open', () => {
    expect(respond({ action: 'accept' }).status).toHaveBeenCalledWith(404);
  });

  it('requires an authenticated user', () => {
    expect(respond({ action: 'accept' }, 'missing', null).status).toHaveBeenCalledWith(401);
  });
});
