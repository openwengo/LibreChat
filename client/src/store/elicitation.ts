import { atom } from 'jotai';
import type { ElicitationState } from 'librechat-data-provider';

type ElicitationsByToolCall = Record<string, ElicitationState>;

const NO_OPEN_ELICITATIONS: ReadonlySet<string> = new Set();

/** Open MCP elicitations, keyed by the tool call whose card renders the form. */
export const elicitationsByToolCallAtom = atom<ElicitationsByToolCall>({});

/** Tool calls waiting on an open elicitation, for the disclosures that must not hide them. */
export const openElicitationToolCallsAtom = atom<ReadonlySet<string>>((get) => {
  const toolCallIds = Object.keys(get(elicitationsByToolCallAtom));
  return toolCallIds.length === 0 ? NO_OPEN_ELICITATIONS : new Set(toolCallIds);
});

export function addElicitation(
  elicitations: ElicitationsByToolCall,
  elicitation: ElicitationState,
): ElicitationsByToolCall {
  const toolCallId = elicitation.tool_call_id;
  return toolCallId ? { ...elicitations, [toolCallId]: elicitation } : elicitations;
}

export function removeElicitation(
  elicitations: ElicitationsByToolCall,
  elicitationId: string,
): ElicitationsByToolCall {
  const entry = Object.entries(elicitations).find(([, value]) => value.id === elicitationId);
  if (!entry) {
    return elicitations;
  }
  const { [entry[0]]: _removed, ...rest } = elicitations;
  return rest;
}
