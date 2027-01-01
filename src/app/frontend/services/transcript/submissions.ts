import { type QueryClient, skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";

import type { PendingAttachment } from "../../../../contracts/composition/submission";
import { sendMessage } from "../client";
import type { TranscriptData } from "./buffer";
import { optimisticTimelineMessage, type OptimisticUser } from "./optimistic";
import { transcriptKey } from "./query";

export interface Submission {
  optimistic: OptimisticUser;
  draftRevision: number;
  attachments: PendingAttachment[];
}
const stagedKey = (id: string) => [...transcriptKey(id), "submissions"] as const,
  empty: OptimisticUser[] = [];

export async function submitMessage(
  client: QueryClient,
  sessionId: string,
  { optimistic, draftRevision, attachments }: Submission,
) {
  const key = stagedKey(sessionId);
  client.setQueryData<OptimisticUser[]>(key, (current = empty) => [...current, optimistic]);
  try {
    await sendMessage(
      sessionId,
      optimistic.content,
      draftRevision,
      optimistic.submissionId,
      attachments,
    );
  } catch (error) {
    client.setQueryData<OptimisticUser[]>(key, (current) =>
      current?.filter((user) => user.key !== optimistic.key),
    );
    throw error;
  }
}

export function useOptimisticView(sessionId: string, { queue, view }: TranscriptData) {
  const client = useQueryClient(),
    { data: staged = empty } = useQuery<OptimisticUser[]>({
      queryKey: stagedKey(sessionId),
      queryFn: skipToken,
    }),
    pending = useMemo(() => {
      if (!staged.length) return staged;
      const acknowledged = new Set(queue.map(({ submissionId }) => submissionId));
      return staged.filter((user) => !acknowledged.has(user.submissionId));
    }, [queue, staged]);
  useEffect(() => {
    if (pending.length !== staged.length) {
      client.setQueryData<OptimisticUser[]>(stagedKey(sessionId), (current) =>
        current === staged ? pending : current,
      );
    }
  }, [client, sessionId, staged, pending]);
  return useMemo(
    () => (pending.length ? [...view, ...pending.map(optimisticTimelineMessage)] : view),
    [pending, view],
  );
}
