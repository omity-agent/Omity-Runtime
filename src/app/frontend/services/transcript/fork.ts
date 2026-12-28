import { useMemo } from "react";

import type { ForkPoint } from "../../../../contracts/commands";
import { batchLengthAt } from "../../../../contracts/transcript/batchBoundary";
import { projectPersistedHistory } from "../../timeline/build/persisted";
import { composerDraftKey, type ComposerDraftTarget } from "../composerDrafts";
import { optimisticTimelineMessage } from "./optimistic";
import { usePendingFork } from "./pendingFork";
import { useSessionTranscript } from "./query";
import type { TranscriptData } from "./reconciliation";
import { useUserMessageSubmissions } from "./submissions";
function previewFork(
  { messages, fileLinks, reasoningTranslations }: TranscriptData,
  { messageId, side }: ForkPoint,
) {
  const index = messages.findIndex((message) => message.id === messageId),
    message = messages[index],
    length =
      side === "after"
        ? batchLengthAt(messages, index)
        : message?.role === "user"
          ? 0
          : message?.toolCalls.some((call) => !call.providerExecuted)
            ? 1
            : undefined;
  if (!message || length === undefined) {
    return { draft: undefined, view: [] };
  }
  const { history } = projectPersistedHistory(
    messages.slice(0, index + length),
    [],
    fileLinks,
    reasoningTranslations,
  );
  return { draft: message.role === "user" ? message.content : "", view: history };
}
export function useForkableTranscript({
  activeSessionId,
  captureNavigation,
  navigate,
  page,
  snapshotThrottleMs,
  sourceSessionId,
}: Omit<Parameters<typeof usePendingFork>[0], "submit"> & {
  activeSessionId?: string;
  snapshotThrottleMs?: number;
  sourceSessionId?: string;
}) {
  const transcript = useSessionTranscript(sourceSessionId, snapshotThrottleMs),
    draftTarget: ComposerDraftTarget =
      page ?? (activeSessionId ? { kind: "session", sessionId: activeSessionId } : { kind: "new" }),
    submissions = useUserMessageSubmissions(
      page ? composerDraftKey(page) : activeSessionId,
      transcript,
    ),
    { busy, ...flow } = usePendingFork({
      captureNavigation,
      navigate,
      page,
      submit: submissions.send,
    }),
    preview = useMemo(() => page && previewFork(transcript, page.point), [page, transcript]),
    pendingPreview =
      preview && flow.pendingMessage
        ? { ...preview, view: [...preview.view, optimisticTimelineMessage(flow.pendingMessage)] }
        : preview;
  return { busy, draftTarget, flow, pendingPreview, submissions };
}
