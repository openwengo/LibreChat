import { randomUUID } from 'crypto';
import { logger } from '@librechat/data-schemas';
import type {
  ElicitationState,
  ElicitationRequest,
  ElicitationResponse,
} from 'librechat-data-provider';
import type { Request, RequestHandler, Response } from 'express';
import type { ElicitationEvent, ServerSentEvent } from '~/types/events';
import { ElicitationResponseSchema } from './zod';

/** Answers one server `elicitation/create` request for the tool call that is waiting on it. */
export type MCPElicitationHandler = (
  request: ElicitationRequest,
  signal: AbortSignal,
) => Promise<ElicitationResponse>;

/** An in-flight tool call that can put an elicitation in front of its user. */
export interface MCPElicitationTarget {
  userId?: string;
  handle: MCPElicitationHandler;
}

export const CANCELLED_ELICITATION: ElicitationResponse = Object.freeze({ action: 'cancel' });

/**
 * The SDK does not say which in-flight request a server-initiated elicitation belongs to, so a
 * shared connection can only route it when every waiting call belongs to the same user. The latest
 * call wins among those; calls from different users are never guessed between.
 */
export function selectElicitationTarget(
  targets: readonly MCPElicitationTarget[],
): MCPElicitationTarget | undefined {
  const latest = targets[targets.length - 1];
  if (!latest || targets.some((target) => target.userId !== latest.userId)) {
    return undefined;
  }
  return latest;
}

export type ElicitationResponseOutcome = 'answered' | 'not_found' | 'forbidden';

interface PendingElicitation {
  state: ElicitationState;
  settle: (response: ElicitationResponse) => void;
}

interface ElicitationPublication {
  userId: string;
  serverName: string;
  toolCallId?: string;
  request: ElicitationRequest;
  signal: AbortSignal;
  publish: (state: ElicitationState) => Promise<void> | void;
  close: (elicitationId: string) => Promise<void> | void;
}

/** Process-local pending elicitations, shared by the tool calls that open them and the route that answers them. */
export class ElicitationRegistry {
  private readonly pending = new Map<string, PendingElicitation>();

  request(input: ElicitationPublication): Promise<ElicitationResponse> {
    if (input.signal.aborted) {
      return Promise.resolve(CANCELLED_ELICITATION);
    }
    const state: ElicitationState = {
      id: randomUUID(),
      serverName: input.serverName,
      userId: input.userId,
      request: input.request,
      timestamp: Date.now(),
      ...(input.toolCallId != null && { tool_call_id: input.toolCallId }),
    };
    return new Promise((resolve) => {
      const settle = (response: ElicitationResponse) => {
        if (!this.pending.delete(state.id)) {
          return;
        }
        input.signal.removeEventListener('abort', cancel);
        resolve(response);
        Promise.resolve(input.close(state.id)).catch((error: unknown) =>
          logger.warn(`[MCP][${state.serverName}] Failed to close elicitation ${state.id}`, error),
        );
      };
      const cancel = () => settle(CANCELLED_ELICITATION);
      this.pending.set(state.id, { state, settle });
      input.signal.addEventListener('abort', cancel, { once: true });
      Promise.resolve(input.publish(state)).catch((error: unknown) => {
        logger.warn(`[MCP][${state.serverName}] Failed to publish elicitation ${state.id}`, error);
        cancel();
      });
    });
  }

  respond(
    elicitationId: string,
    userId: string,
    response: ElicitationResponse,
  ): ElicitationResponseOutcome {
    const entry = this.pending.get(elicitationId);
    if (!entry) {
      return 'not_found';
    }
    if (entry.state.userId !== userId) {
      return 'forbidden';
    }
    entry.settle(response);
    return 'answered';
  }

  get size(): number {
    return this.pending.size;
  }
}

const headlessRuns = new WeakSet<object>();

/**
 * Marks a run nobody watches, keyed by its request-scoped MCP context: a run a trigger delivery
 * started for a schedule, a personal API key or an event subscription, fresh, resumed or run by
 * hand. Its MCP tool calls get no elicitation handler, so a server's question is cancelled at
 * once rather than held until the server or the tool times out. A delivery the server made for
 * itself, such as a queued turn, has no subject and keeps its handler: its chat may be open.
 */
export function markHeadlessElicitations(
  requestContext: object | undefined,
  /** The run's `ExecutionContext` (structural, so this module stays below the agents layer). */
  executionContext:
    | { readonly source: { readonly type: string; readonly [field: string]: unknown } }
    | undefined,
): void {
  const source = executionContext?.source;
  if (requestContext && source?.type === 'trigger' && source.subject != null) {
    headlessRuns.add(requestContext);
  }
}

/** Whether `markHeadlessElicitations` marked the run that owns this request-scoped MCP context. */
export function isHeadlessElicitationRun(requestContext: object | null | undefined): boolean {
  return requestContext != null && headlessRuns.has(requestContext);
}

/**
 * Builds the elicitation handler for one tool call whose user is watching its resumable stream.
 * Headless callers (triggered runs, non-streaming endpoints) and calls without a tool call to
 * render the form under get none, so their elicitations are cancelled at once instead of waiting
 * for a form nobody can see.
 */
export function createToolCallElicitation({
  registry,
  jobs,
  streamId,
  jobCreatedAt,
  userId,
  serverName,
  toolCallId,
  headless,
}: {
  registry: ElicitationRegistry;
  jobs: {
    emitChunk: (
      streamId: string,
      event: ServerSentEvent,
      options?: { expectedCreatedAt?: number },
    ) => Promise<void>;
  };
  streamId?: string | null;
  jobCreatedAt?: number;
  userId?: string;
  serverName: string;
  toolCallId?: string;
  headless: boolean;
}): MCPElicitationHandler | undefined {
  if (!streamId || !userId || !toolCallId || headless) {
    return undefined;
  }
  const emit = (frame: ElicitationEvent) =>
    jobs.emitChunk(streamId, frame, { expectedCreatedAt: jobCreatedAt });
  return (request, signal) =>
    registry.request({
      userId,
      serverName,
      toolCallId,
      request,
      signal,
      publish: (elicitationData) =>
        emit({ type: 'elicitation_created', elicitationData, timestamp: Date.now() }),
      close: (elicitationId) => emit({ type: 'elicitation_closed', elicitationId }),
    });
}

/** `POST /api/mcp/elicitations/:id/respond`: only the user the elicitation was shown to may answer it. */
export function createElicitationResponseHandler(registry: ElicitationRegistry): RequestHandler {
  return (req: Request, res: Response) => {
    const userId = (req as Request & { user?: { id?: string } }).user?.id;
    if (!userId) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    const parsed = ElicitationResponseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid action. Must be accept, decline, or cancel' });
      return;
    }
    const outcome = registry.respond(req.params.id, userId, parsed.data);
    if (outcome === 'not_found') {
      res.status(404).json({ error: 'Elicitation not found' });
      return;
    }
    if (outcome === 'forbidden') {
      res.status(403).json({ error: 'Access denied' });
      return;
    }
    res.json({ success: true, message: 'Response sent successfully' });
  };
}
