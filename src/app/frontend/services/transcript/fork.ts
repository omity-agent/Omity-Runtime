import { useMemo } from "react";

import type { ForkPoint } from "../../../../contracts/commands";
import { buildTimeline } from "../../timeline";
import { projectPersistedHistory } from "../../timeline/build/persisted";
import { composerDraftKey, type ComposerDraftTarget } from "../composerDrafts";
import type { TranscriptData } from "./buffer";
import { optimisticTimelineMessage } from "./optimistic";
import { usePendingFork } from "./pendingFork";
import { useSessionTranscript } from "./query";
import { useUserMessageSubmissions } from "./submissions";
function previewFork(transcript: TranscriptData, point: ForkPoint) {
  const { messages, queue, reasoningTranslations } = transcript,
    { side } = point,
    index = messages.findIndex((message) =>
      "inputId" in point ? message.inputId === point.inputId : message.id === point.messageId,
    );
  if ("inputId" in point && index < 0) {
    const position = queue.findIndex((input) => input.id === point.inputId);
    if (position < 0) {
      return { draft: undefined, view: [] };
    }
    return {
      draft: queue[position]!.content,
      view: buildTimeline({ ...transcript, events: [], queue: queue.slice(0, position) }),
    };
  }
  const message = messages[index],
    length =
      side === "after"
        ? message?.batchSize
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
