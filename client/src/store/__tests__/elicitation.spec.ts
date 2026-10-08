import { ContentTypes } from 'librechat-data-provider';
import type { ElicitationState, TMessageContentParts } from 'librechat-data-provider';
import { addElicitation, removeElicitation, hasOpenElicitationInPart } from '../elicitation';

const elicitation = (id: string, toolCallId?: string): ElicitationState => ({
  id,
  serverName: 'forms',
  userId: 'user-1',
  timestamp: 1,
  request: { message: 'City?', requestedSchema: { type: 'object', properties: {} } },
  ...(toolCallId && { tool_call_id: toolCallId }),
});

describe('elicitation state', () => {
  it("shows a newer elicitation in place of the call's previous one", () => {
    const first = addElicitation({}, elicitation('a', 'call-1'));
    expect(addElicitation(first, elicitation('b', 'call-1'))).toEqual({
      'call-1': elicitation('b', 'call-1'),
    });
  });

  it('ignores an elicitation with no tool call to render under', () => {
    const state = {};
    expect(addElicitation(state, elicitation('a'))).toBe(state);
  });

  it('closes by elicitation id and keeps state identity when nothing matches', () => {
    const state = addElicitation(
      addElicitation({}, elicitation('a', 'call-1')),
      elicitation('b', 'call-2'),
    );
    expect(removeElicitation(state, 'a')).toEqual({ 'call-2': elicitation('b', 'call-2') });
    expect(removeElicitation(state, 'missing')).toBe(state);
  });
});

describe('hasOpenElicitationInPart', () => {
  const call = (id: string, subagent_content?: TMessageContentParts[]) =>
    ({
      type: ContentTypes.TOOL_CALL,
      [ContentTypes.TOOL_CALL]: { id, name: 'lookup', args: '{}', subagent_content },
    }) as unknown as TMessageContentParts;

  it('finds a waiting call directly and through a subagent', () => {
    const open = new Set(['inner']);
    expect(hasOpenElicitationInPart(call('inner'), open)).toBe(true);
    expect(hasOpenElicitationInPart(call('outer', [call('inner')]), open)).toBe(true);
    expect(hasOpenElicitationInPart(call('other'), open)).toBe(false);
  });

  it('ignores parts that are not tool calls', () => {
    const text = { type: ContentTypes.TEXT, text: 'inner' } as unknown as TMessageContentParts;
    expect(hasOpenElicitationInPart(text, new Set(['inner']))).toBe(false);
  });
});
