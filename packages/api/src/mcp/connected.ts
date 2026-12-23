/**
 * @fileoverview The MCP servers a user can use without being asked, for model
 * specs with `mcpAuto`.
 *
 * A server qualifies when connecting it needs nothing from the user: it takes no
 * per-user credentials, or the user already supplied them, which shows as a
 * cached tool catalog or, after a restart has emptied that cache, as variables
 * filled in and a stored OAuth authorization. A server that would need the user
 * is left out rather than prompted for; one whose stored sign-in turns out to be
 * dead when the turn connects it asks again, as a selected server would.
 *
 * The catalog cache costs nothing to read, so it is checked first; the stored
 * authorization is read only for the servers it misses. A server found
 * unconnected is not read again for that user before `recheckMs`, unless the
 * user's credentials for it changed since: every such change (a sign-in, saved
 * or removed variables, a revocation) publishes a new catalog generation, which
 * ends the wait at once.
 *
 * @module packages/api/src/mcp/connected
 */

import { logger } from '@librechat/data-schemas';
import type { MCPServerStatus } from 'librechat-data-provider';
import type { ParsedServerConfig } from '~/mcp/types';
import { isOAuthServer, hasCustomUserVars, isChatSelectableMCPServer } from '~/mcp/utils';

/** Bounds the token-store reads repeated for servers a user never connected. */
const RECHECK_MS = 15 * 60 * 1000;
/** Users whose unconnected servers are remembered; the oldest are forgotten past it. */
const MAX_USERS = 10_000;

export interface ConnectedUser {
  id: string;
  role?: string;
}

/** One user's readiness reads, sharing that user's lookups across servers. */
export interface ReadinessLookups {
  /** `needs_configuration` while a required variable is missing. */
  getConfigurationState: (
    serverName: string,
    config: ParsedServerConfig,
  ) => Promise<MCPServerStatus['configurationState']>;
  /** Whether a usable OAuth authorization is stored for the server; undefined when unknown. */
  hasAuthorization: (
    serverName: string,
    config: ParsedServerConfig,
  ) => Promise<boolean | undefined>;
}

export interface ConnectedServerDeps {
  /** The user's cached tool catalog for a server, or null when none is cached. */
  getMCPServerTools: (
    userId: string,
    serverName: string,
  ) => Promise<Record<string, unknown> | null>;
  /** The user's catalog generation for a server, renewed by every credential change. */
  getCatalogGeneration: (userId: string, serverName: string) => Promise<string>;
  createReadinessLookups: (
    user: ConnectedUser,
    servers: Record<string, ParsedServerConfig>,
  ) => ReadinessLookups;
  recheckMs?: number;
  now?: () => number;
}

export interface ConnectedServerQuery {
  user: ConnectedUser;
  /** `true` for every server that may come in by itself, or the names to consider. */
  selection: true | readonly string[];
  /** The servers this user can reach, with the registry's tier precedence applied. */
  accessible: Record<string, ParsedServerConfig>;
}

/** Resolves the servers of a query the user can use now, in the order considered. */
export type ConnectedServerResolver = (query: ConnectedServerQuery) => Promise<string[]>;

/** Whether connecting the server waits on the user: a sign-in or variables to fill in. */
function needsUser(config: ParsedServerConfig): boolean {
  return isOAuthServer(config) || hasCustomUserVars(config);
}

/**
 * The candidates of a query. `true` takes what the chat picker offers, except a
 * server whose own `mcpAuto: false` leaves it to the user to pick. A list is the
 * operator's choice, as a spec's `mcpServers` is, so either kind still counts
 * when it is named.
 */
function candidates({ selection, accessible }: ConnectedServerQuery): string[] {
  if (selection === true) {
    return Object.keys(accessible).filter(
      (name) => accessible[name].mcpAuto !== false && isChatSelectableMCPServer(accessible[name]),
    );
  }
  return [...new Set(selection)].filter((name) => accessible[name] != null);
}

/** Whether a server that waits on the user has what it needs: its variables, then its sign-in.
 *  Undefined while nothing can tell. */
async function isReady(
  lookups: ReadinessLookups,
  name: string,
  config: ParsedServerConfig,
): Promise<boolean | undefined> {
  if ((await lookups.getConfigurationState(name, config)) === 'needs_configuration') {
    return false;
  }
  return !isOAuthServer(config) || lookups.hasAuthorization(name, config);
}

interface Absence {
  until: number;
  generation: string;
}

export function createConnectedServerResolver(deps: ConnectedServerDeps): ConnectedServerResolver {
  const recheckMs = deps.recheckMs ?? RECHECK_MS;
  const now = deps.now ?? Date.now;
  /** Per user, the servers found unconnected: until when, and under which generation. */
  const unconnected = new Map<string, Map<string, Absence>>();

  /** Undefined when unreadable: such a server is checked, and its result not remembered. */
  const generationOf = async (userId: string, name: string): Promise<string | undefined> => {
    try {
      return await deps.getCatalogGeneration(userId, name);
    } catch {
      return undefined;
    }
  };

  const isWaiting = async (userId: string, name: string, at: number): Promise<boolean> => {
    const absence = unconnected.get(userId)?.get(name);
    if (absence == null || absence.until <= at) {
      return false;
    }
    return (await generationOf(userId, name)) === absence.generation;
  };

  const remember = (userId: string, found: Array<[string, string]>, at: number): void => {
    const servers = unconnected.get(userId) ?? new Map<string, Absence>();
    for (const [name, absence] of servers) {
      if (absence.until <= at) {
        servers.delete(name);
      }
    }
    for (const [name, generation] of found) {
      servers.set(name, { until: at + recheckMs, generation });
    }
    /** Re-inserted so the map's order is recency, and the oldest user goes first. */
    unconnected.delete(userId);
    if (servers.size > 0) {
      unconnected.set(userId, servers);
    }
    while (unconnected.size > MAX_USERS) {
      const oldest = unconnected.keys().next().value;
      if (oldest == null) {
        break;
      }
      unconnected.delete(oldest);
    }
  };

  return async (query) => {
    const { user, accessible } = query;
    const names = candidates(query);
    if (names.length === 0) {
      return [];
    }
    const at = now();
    const ready = new Set<string>();
    const unchecked: Record<string, ParsedServerConfig> = {};
    await Promise.all(
      names.map(async (name) => {
        const config = accessible[name];
        if (!needsUser(config) || (await deps.getMCPServerTools(user.id, name)) != null) {
          ready.add(name);
          return;
        }
        if (!(await isWaiting(user.id, name, at))) {
          unchecked[name] = config;
        }
      }),
    );

    const checked = Object.keys(unchecked);
    if (checked.length > 0) {
      const lookups = deps.createReadinessLookups(user, unchecked);
      const missing: Array<[string, string]> = [];
      let failed = 0;
      await Promise.all(
        checked.map(async (name) => {
          /** Read before the check, so a change made during it still ends the wait. */
          const generation = await generationOf(user.id, name);
          try {
            const isUsable = await isReady(lookups, name, unchecked[name]);
            if (isUsable === undefined) {
              failed++;
            } else if (isUsable) {
              ready.add(name);
            } else if (generation != null) {
              missing.push([name, generation]);
            }
          } catch {
            /** Not remembered: a failed read says nothing about the user's connection. */
            failed++;
          }
        }),
      );
      remember(user.id, missing, at);
      if (failed > 0) {
        logger.warn(
          '[MCP] Could not read whether the user connected some servers; leaving them out',
          {
            servers: failed,
          },
        );
      }
    }
    return names.filter((name) => ready.has(name));
  };
}
