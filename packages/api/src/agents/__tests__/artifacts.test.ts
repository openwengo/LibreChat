import { projectArtifactPayload } from '@librechat/agents';
import { AIMessage, HumanMessage, ToolMessage } from '@langchain/core/messages';
import type { BaseMessage } from '@langchain/core/messages';

/**
 * A generated image reaches the model in the message that follows its tool result. Guards
 * `patches/@librechat+agents+4.0.4.patch`: unpatched, measuring a data URL drained a shared
 * 1M-character work budget, so any image over ~500k characters was omitted whatever
 * `maxToolResultChars` allowed. A dependency bump that drops the patch fails here.
 */
describe('generated image artifacts', () => {
  const dataUrl = (payloadChars: number) => `data:image/png;base64,${'A'.repeat(payloadChars)}`;

  const movedContent = (url: string, maxChars: number) => {
    const messages: BaseMessage[] = [
      new HumanMessage('draw a cat'),
      new AIMessage({
        content: '',
        tool_calls: [{ id: 'call_1', name: 'image_gen_oai', args: { prompt: 'a cat' } }],
      }),
      new ToolMessage({
        tool_call_id: 'call_1',
        name: 'image_gen_oai',
        content: [{ type: 'text', text: 'generated_image_id: "img-1"' }],
        artifact: { content: [{ type: 'image_url', image_url: { url } }], file_ids: ['img-1'] },
      }),
    ];
    const projected = projectArtifactPayload(messages, maxChars);
    const moved = projected[projected.length - 1];
    return moved.content as Array<{ type: string; text?: string; image_url?: { url: string } }>;
  };

  it('moves a 1.2 MB image when maxToolResultChars allows it', () => {
    const url = dataUrl(1_600_000);

    const content = movedContent(url, 8_000_000);

    expect(content.find((part) => part.type === 'image_url')?.image_url?.url).toBe(url);
  });

  it('still omits an image larger than maxToolResultChars', () => {
    const content = movedContent(dataUrl(1_600_000), 400_000);

    expect(content.some((part) => part.type === 'image_url')).toBe(false);
    expect(content.map((part) => part.text).join('\n')).toContain(
      '[omitted 1 oversized atomic tool-content block: image_url]',
    );
  });
});
