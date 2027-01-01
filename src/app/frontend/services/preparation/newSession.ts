import { useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";

import type {
  InitialSessionState,
  PendingAttachment,
} from "../../../../contracts/composition/submission";
import { type Navigation, sessionPage } from "../../route";
import { createSession } from "../client";
import { sessionDirectory } from "../events/sessionDirectory";
import type { useNewSessionDraft } from "./editorState";
export function useCreateSession(
  preparation: ReturnType<typeof useNewSessionDraft>,
  { captureNavigation, navigate }: Navigation,
) {
  const queryClient = useQueryClient();
  return useCallback(
    async (initialState: InitialSessionState, attachments: PendingAttachment[]) => {
      const canNavigate = captureNavigation();
      await preparation.flush();
      const result = await createSession(
        preparation.workspace,
        preparation.draft.profile,
        initialState,
        attachments,
      );
      sessionDirectory(queryClient).apply(result);
      await preparation.clear(initialState.draftRevision ?? 0);
      if (canNavigate()) {
        navigate(sessionPage(result.session.id));
      }
    },
    [captureNavigation, navigate, preparation, queryClient],
  );
}
