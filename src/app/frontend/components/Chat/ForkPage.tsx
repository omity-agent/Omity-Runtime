import { useCallback, useMemo } from "react";

import type { ForkPage as ForkRoute, Navigation } from "../../route";
import type { AppSettings } from "../../services/queries";
import type { TranscriptData } from "../../services/transcript/buffer";
import { previewFork } from "../../services/transcript/fork";
import { optimisticTimelineMessage } from "../../services/transcript/optimistic";
import { usePendingFork } from "../../services/transcript/pendingFork";
import { latestUsage, useSessionTranscript } from "../../services/transcript/query";
import { Composer } from "./Composer";
import { Conversation } from "./Conversation";
import { chatPage } from "./layout";

export function ForkPage({
  page,
  settings,
  navigation,
  readOnly,
}: {
  page: ForkRoute;
  settings: AppSettings;
  navigation: Navigation;
  readOnly: boolean;
}) {
  const { sourceSessionId } = page,
    { frontend } = settings,
    select = useCallback((data: TranscriptData) => previewFork(data, page.point), [page]),
    { draft, view } = useSessionTranscript(
      sourceSessionId,
      frontend.transcriptSnapshotThrottleMs,
      select,
    ),
    { actions, pendingMessage } = usePendingFork(page, navigation),
    target = useMemo(() => ({ kind: "fork" as const, page, draft }), [page, draft]),
    messages = useMemo(
      () => (pendingMessage ? [...view, optimisticTimelineMessage(pendingMessage)] : view),
      [pendingMessage, view],
    );
  return (
    <div className={chatPage}>
      <Conversation
        sessionId={sourceSessionId}
        translationSettings={frontend.reasoningTranslation}
        messages={messages}
      />
      {!readOnly && (
        <Composer settings={settings} target={target} actions={actions} usage={latestUsage(view)} />
      )}
    </div>
  );
}
