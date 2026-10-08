import type { ElicitationState } from 'librechat-data-provider';
import { useRespondToElicitation } from '~/hooks/Chat/useElicitation';
import ElicitationForm from './ElicitationForm';

/** Mounted only while an elicitation is open, so idle tool cards hold no answer mutation. */
export default function Elicitation({ elicitation }: { elicitation: ElicitationState }) {
  const respond = useRespondToElicitation(elicitation.id);
  return (
    <div className="mt-4 space-y-4">
      <ElicitationForm
        request={elicitation.request}
        serverName={elicitation.serverName}
        onAccept={(content) => respond({ action: 'accept', content })}
        onDecline={() => respond({ action: 'decline' })}
        onCancel={() => respond({ action: 'cancel' })}
      />
    </div>
  );
}
