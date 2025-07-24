import type { ElicitationState } from 'librechat-data-provider';
import { addElicitation, removeElicitation } from '../elicitation';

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
