import { ContentTypes } from 'librechat-data-provider';
import type { StoredContentPart } from 'librechat-data-provider';
import { hasOpenInputInPart } from '../pending';

const call = (id: string, subagent_content?: StoredContentPart[]) =>
  ({
    type: ContentTypes.TOOL_CALL,
    [ContentTypes.TOOL_CALL]: { id, name: 'lookup', args: '{}', subagent_content },
  }) as unknown as StoredContentPart;

describe('hasOpenInputInPart', () => {
  it('finds a waiting call directly and through a subagent', () => {
    const open = new Set(['inner']);
    expect(hasOpenInputInPart(call('inner'), open)).toBe(true);
    expect(hasOpenInputInPart(call('outer', [call('inner')]), open)).toBe(true);
    expect(hasOpenInputInPart(call('other'), open)).toBe(false);
  });

  it('ignores parts that are not tool calls, and every part while nothing waits', () => {
    const text = { type: ContentTypes.TEXT, text: 'inner' } as unknown as StoredContentPart;
    expect(hasOpenInputInPart(text, new Set(['inner']))).toBe(false);
    expect(hasOpenInputInPart(call('inner'), new Set())).toBe(false);
  });
});
