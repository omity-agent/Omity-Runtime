import { initialAttachmentTexts } from "../../../../../contracts/composition/attachments";
import type {
  InitialSessionState,
  PendingAttachment,
} from "../../../../../contracts/composition/submission";
import type { usePendingAttachments } from "../../../services/drafts/pendingAttachments";
import { useFormSubmission } from "../../../services/drafts/useFormSubmission";
export function useSessionCreation({
  attachmentsRef,
  onCreate,
  optionsReady,
  state,
  workspace,
}: {
  attachmentsRef: ReturnType<typeof usePendingAttachments>;
  onCreate: (state: InitialSessionState, attachments: PendingAttachment[]) => Promise<void>;
  optionsReady: boolean;
  state: InitialSessionState;
  workspace: string;
}) {
  "use no memo";
  const { history, message, model } = state,
    complete =
      optionsReady &&
      workspace.trim().length > 0 &&
      message.trim().length > 0 &&
      history.every(({ user, assistant }) => user.trim().length > 0 && assistant.trim().length > 0);
  return useFormSubmission(complete, () =>
    onCreate(
      { ...state, model: model?.trim() },
      attachmentsRef.current.values(initialAttachmentTexts(history, message)),
    ),
  );
}
