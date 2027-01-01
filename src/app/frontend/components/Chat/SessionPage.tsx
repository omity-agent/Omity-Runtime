import { useCallback, useMemo } from "react";

import { isRunningStatus } from "../../../../domain/session/control";
import { forkPage, type Navigation } from "../../route";
import { cancelTool, type SessionInfo } from "../../services/client";
import type { AppSettings } from "../../services/queries";
import { useSessionActions } from "../../services/sessionMutations";
import type { TranscriptData } from "../../services/transcript/buffer";
import { useSessionTranscript, useTranscriptUsage } from "../../services/transcript/query";
import { useOptimisticView } from "../../services/transcript/submissions";
import { Composer } from "./Composer";
import { Conversation } from "./Conversation";
import { chatPage } from "./layout";
import type { ForkActions } from "./messages/ForkButton";

interface SessionProps {
  session: SessionInfo;
  settings: AppSettings;
  navigation: Navigation;
}
export function SessionPage({ session, settings, navigation }: SessionProps) {
  const actions = useSessionActions(session.id, navigation),
    usage = useTranscriptUsage(session.id),
    target = useMemo(() => ({ kind: "session" as const, session }), [session]);
  return (
    <div className={chatPage}>
      <SessionTranscript
        session={session}
        settings={settings}
        navigation={navigation}
        deleting={actions.busy}
      />
      {!session.parentId && (
        <Composer settings={settings} target={target} usage={usage} actions={actions} />
      )}
    </div>
  );
}
function fullTranscript(data: TranscriptData) {
  return data;
}
function SessionTranscript({
  session,
  settings: { frontend },
  navigation: { navigate },
  deleting,
}: SessionProps & { deleting: boolean }) {
  const { id } = session,
    transcript = useSessionTranscript(
      id,
      frontend.transcriptSnapshotThrottleMs,
      fullTranscript,
      !deleting,
    ),
    messages = useOptimisticView(id, transcript),
    fork = useMemo<ForkActions | undefined>(
      () =>
        session.parentId
          ? undefined
          : {
              forkDisabled: deleting || isRunningStatus(session.status),
              onFork: (point) => navigate(forkPage(id, point)),
            },
      [deleting, id, navigate, session.parentId, session.status],
    ),
    cancel = useCallback(
      async (callId: string) => {
        await cancelTool(id, callId);
      },
      [id],
    );
  return (
    <Conversation
      sessionId={id}
      messages={messages}
      translationSettings={frontend.reasoningTranslation}
      fork={fork}
      onCancelTool={cancel}
    />
  );
}
