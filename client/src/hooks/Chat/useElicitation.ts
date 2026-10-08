import { useMemo, useCallback } from 'react';
import { selectAtom } from 'jotai/utils';
import { useAtomValue, useSetAtom } from 'jotai';
import type { ElicitationResponse, ElicitationState } from 'librechat-data-provider';
import { elicitationsByToolCallAtom, removeElicitation } from '~/store/elicitation';
import { useRespondToElicitationMutation } from '~/data-provider';

/** The open elicitation a tool call is waiting on, if any. */
export function useElicitation(toolCallId?: string): ElicitationState | null {
  const elicitationAtom = useMemo(
    () =>
      selectAtom(elicitationsByToolCallAtom, (elicitations) =>
        toolCallId ? (elicitations[toolCallId] ?? null) : null,
      ),
    [toolCallId],
  );
  return useAtomValue(elicitationAtom);
}

/** Sends the user's answer and closes the form once the server took it. */
export function useRespondToElicitation(elicitationId: string) {
  const setElicitations = useSetAtom(elicitationsByToolCallAtom);
  const { mutateAsync } = useRespondToElicitationMutation();
  return useCallback(
    async (response: ElicitationResponse) => {
      await mutateAsync({ elicitationId, response });
      setElicitations((prev) => removeElicitation(prev, elicitationId));
    },
    [elicitationId, mutateAsync, setElicitations],
  );
}
