import { useCallback, useEffect, useState } from "react";

import type { PendingAttachment } from "../../../../contracts/composition/submission";
import { sendMessage } from "../client";
import type { TranscriptData } from "./buffer";
import { optimisticTimelineMessage, type OptimisticUser } from "./optimistic";
export function useUserMessageSubmissions(
  sessionId: string | undefined,
  transcript: TranscriptData,
) {
  const [staged, setStaged] = useState<OptimisticUser[]>([]),
    acknowledged = new Set(transcript.queue.map(({ submissionId }) => submissionId)),
    pending = staged.filter(
      (user) => user.sessionId !== sessionId || !acknowledged.has(user.submissionId),
    ),
    view = [
      ...transcript.view,
      ...pending.filter((user) => user.sessionId === sessionId).map(optimisticTimelineMessage),
    ];
  useEffect(() => {
    if (pending.length === staged.length) {
      return undefined;
    }
    const frame = requestAnimationFrame(() => {
      setStaged((current) => (current === staged ? pending : current));
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [pending, staged]);
  const send = useCallback(
    async (optimistic: OptimisticUser, draftRevision: number, attachments: PendingAttachment[]) => {
      setStaged((current) => [...current, optimistic]);
      try {
        await sendMessage(
          optimistic.sessionId,
          optimistic.content,
          draftRevision,
          optimistic.submissionId,
          attachments,
        );
      } catch (error) {
        setStaged((current) => current.filter(({ key }) => key !== optimistic.key));
        throw error;
      }
    },
    [setStaged],
  );
  return { send, view };
}
