import { memo } from 'react';
import { clickHouseToolInfo } from '@librechat/chat/clickhouse';
import { Part as ChatPart, partRenderers, extendPartRenderers } from '@librechat/chat/components';
import type { PartRenderers, ToolRenderProps } from '@librechat/chat/components';
import type { StoredContentPart, TAttachment } from 'librechat-data-provider';
import type { ReactNode } from 'react';
/** Registers the key dialog and recovery actions an error part draws through the host. */
import '~/components/Messages/Content/Error/register';
import useAskAnswerMode from '~/hooks/Input/useAskAnswerMode';
import { useElicitation } from '~/hooks/Chat/useElicitation';
import { useChatApprovalHost } from './ApprovalContext';
import { setAppApprovalHooks } from './Parts/slots';
import Elicitation from './Elicitation';
import './toolCallSlots';

/** A paused question or tool call resumes through the chat's approval host, and a question can
 *  move into this app's composer. */
setAppApprovalHooks({
  useApprovalResumeHost: useChatApprovalHost,
  useAskAnswerMode,
});

/** An MCP server's open question for this tool call; renders nothing otherwise. */
function ToolCallElicitation({ toolCallId }: { toolCallId: string }) {
  const elicitation = useElicitation(toolCallId);
  return elicitation ? <Elicitation key={elicitation.id} elicitation={elicitation} /> : null;
}

/** Any tool card also shows the form of an MCP elicitation open on its call. */
const wrapTool = (card: ReactNode, props: ToolRenderProps): ReactNode => {
  const wrapped = partRenderers().wrapTool?.(card, props) ?? card;
  const toolCallId = props.toolCall.id;
  if (!toolCallId) {
    return wrapped;
  }
  return (
    <>
      {wrapped}
      <ToolCallElicitation toolCallId={toolCallId} />
    </>
  );
};

/** The chat package's renderers: this app draws every part with them, and the tools of a ClickHouse
 *  server with the package's card for them. */
export const renderers: PartRenderers = extendPartRenderers({
  matchToolInfo: clickHouseToolInfo(),
  wrapTool,
});

type PartProps = {
  part?: StoredContentPart;
  isLast?: boolean;
  isSubmitting: boolean;
  showCursor: boolean;
  isCreatedByUser: boolean;
  attachments?: TAttachment[];
  hideAttachments?: boolean;
  onToolExpand?: () => void;
};

/** One content part, drawn with the chat package's renderers. */
const Part = memo(function Part(props: PartProps) {
  return <ChatPart {...props} renderers={renderers} />;
});
Part.displayName = 'Part';

export default Part;
