import { useMemo, useCallback } from 'react';
import { useAtom } from 'jotai';
import { useAtomCallback } from 'jotai/utils';
import type { TEphemeralAgent, TModelSpec } from 'librechat-data-provider';
import { mcpAutoAtom, mcpExcludedAtom } from '~/store';

/** A spec's `mcpAuto` with the user's own say over it. */
export interface AutoServers {
  /** The servers the spec considers: every one, or the named ones. */
  offered: true | string[];
  enabled: boolean;
  setEnabled: (enabled: boolean) => void;
  /** Servers the user keeps out, in every conversation. */
  excluded: ReadonlySet<string>;
  setExcluded: (serverName: string, excluded: boolean) => void;
}

/** Undefined for a spec without `mcpAuto`, which gives the user nothing to decide. */
export function useAutoServers(mcpAuto: TModelSpec['mcpAuto']): AutoServers | undefined {
  const [enabled, setEnabled] = useAtom(mcpAutoAtom);
  const [names, setNames] = useAtom(mcpExcludedAtom);

  const setExcluded = useCallback(
    (serverName: string, excluded: boolean) =>
      setNames((current) => {
        const others = toNames(current).filter((name) => name !== serverName);
        return excluded ? [...others, serverName] : others;
      }),
    [setNames],
  );

  return useMemo(() => {
    if (mcpAuto == null || mcpAuto === false || (Array.isArray(mcpAuto) && mcpAuto.length === 0)) {
      return undefined;
    }
    return {
      offered: mcpAuto,
      enabled: enabled !== false,
      setEnabled,
      excluded: new Set(toNames(names)),
      setExcluded,
    };
  }, [mcpAuto, enabled, setEnabled, names, setExcluded]);
}

/** What local storage holds is not checked on read, so a damaged value counts as none. */
function toNames(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((name) => typeof name === 'string') : [];
}

/**
 * The toggles a turn sends, with the user's `mcpAuto` preferences in place of any
 * an earlier turn left on the conversation. Defaults add nothing to the request.
 */
export function withAutoServers(
  agent: TEphemeralAgent | null,
  { enabled, excluded }: { enabled: boolean; excluded: string[] },
): TEphemeralAgent | null {
  const next: TEphemeralAgent = { ...agent };
  delete next.mcp_auto;
  delete next.mcp_excluded;
  if (!enabled) {
    return { ...next, mcp_auto: false };
  }
  if (excluded.length > 0) {
    return { ...next, mcp_excluded: excluded };
  }
  return agent == null ? null : next;
}

/** Wraps the conversation's toggles so every submission carries the preferences above. */
export function useSubmittedToggles(
  getToggles: (conversationId: string) => TEphemeralAgent | null,
  /** Whether any spec offers `mcpAuto`; without one the preferences say nothing. */
  offered: boolean,
): (conversationId: string) => TEphemeralAgent | null {
  return useAtomCallback(
    useCallback(
      (get, _set, conversationId: string) => {
        const agent = getToggles(conversationId);
        if (!offered) {
          return agent;
        }
        return withAutoServers(agent, {
          enabled: get(mcpAutoAtom) !== false,
          excluded: toNames(get(mcpExcludedAtom)),
        });
      },
      [getToggles, offered],
    ),
  );
}
