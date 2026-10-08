import { atom } from 'jotai';
import { ContentTypes } from 'librechat-data-provider';
import type { Agents, ElicitationState, TMessageContentParts } from 'librechat-data-provider';

type ElicitationsByToolCall = Record<string, ElicitationState>;

type ToolCallWithNestedContent = Agents.ToolCall & {
  subagent_content?: TMessageContentParts[];
};

const NO_OPEN_ELICITATIONS: ReadonlySet<string> = new Set();

/** Open MCP elicitations, keyed by the tool call whose card renders the form. */
export const elicitationsByToolCallAtom = atom<ElicitationsByToolCall>({});

/** Tool calls waiting on an open elicitation, for the disclosures that must not hide them. */
export const openElicitationToolCallsAtom = atom<ReadonlySet<string>>((get) => {
  const toolCallIds = Object.keys(get(elicitationsByToolCallAtom));
  return toolCallIds.length === 0 ? NO_OPEN_ELICITATIONS : new Set(toolCallIds);
});

/**
 * True when the part, or a subagent call nested in it, waits on an open elicitation. Like a
 * pending approval, that is the run blocked on the reader, so no fold may hide its form.
 */
export function hasOpenElicitationInPart(
  part: TMessageContentParts,
  toolCallIds: ReadonlySet<string>,
): boolean {
  if (toolCallIds.size === 0 || part.type !== ContentTypes.TOOL_CALL) {
    return false;
  }
  const toolCall = part[ContentTypes.TOOL_CALL] as ToolCallWithNestedContent | undefined;
  if (toolCall == null) {
    return false;
  }
  if (toolCall.id != null && toolCallIds.has(toolCall.id)) {
    return true;
  }
  return (
    Array.isArray(toolCall.subagent_content) &&
    toolCall.subagent_content.some((nested) => hasOpenElicitationInPart(nested, toolCallIds))
  );
}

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
