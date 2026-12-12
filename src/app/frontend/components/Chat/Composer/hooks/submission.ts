import { localize } from "../../../../i18n";
import { composerDraftKey } from "../../../../services/composerDrafts";
import type { usePendingAttachments } from "../../../../services/drafts/pendingAttachments";
import { useFormSubmission } from "../../../../services/drafts/useFormSubmission";
import { createOptimisticUser } from "../../../../services/transcript/optimistic";
import type { useMessageCandidates } from "../../MarkdownEditor/candidateBrowsing";
import type { useQuestionAnswerState } from "../AskUser/state";
import type { ComposerProps } from "../props";
import type { useComposerDraft } from "./editing";
export function useComposerSubmit({
  answerState,
  askUser,
  attachmentsRef,
  candidates,
  disabled,
  editor,
  onAnswer,
  onSend,
}: Pick<ComposerProps, "askUser" | "disabled" | "onAnswer" | "onSend"> & {
  answerState: ReturnType<typeof useQuestionAnswerState>;
  attachmentsRef: ReturnType<typeof usePendingAttachments>;
  candidates: ReturnType<typeof useMessageCandidates>;
  editor: ReturnType<typeof useComposerDraft>;
}) {
  const { note, options } = answerState,
    ready = askUser
      ? Boolean(onAnswer) &&
        (askUser.kind !== "choice" || options.length > 0 || Boolean(note.trim()))
      : Boolean(candidates.content.trim());
  return useFormSubmission(!disabled && ready, async () => {
    if (askUser) {
      if (onAnswer) {
        await onAnswer(
          askUser.callId,
          askUser.kind === "choice"
            ? { kind: "choice", note, options }
            : { answer: note, kind: "open_ended" },
        );
        answerState.clear();
      }
      return;
    }
    const { target, revisionRef, saverRef } = editor,
      content = candidates.contentRef.current;
    if (!content.trim()) {
      return;
    }
    if (target.kind === "new") {
      throw new Error(localize("diagnostics:composer.chatProtocolUnsupported"));
    }
    const id = target.kind === "session" ? target.sessionId : composerDraftKey(target),
      optimistic = createOptimisticUser(id, content),
      sending = onSend(optimistic, revisionRef.current, attachmentsRef.current.values([content]));
    saverRef.current?.discardPending();
    editor.replace("");
    candidates.reset("");
    try {
      await sending;
    } catch (error) {
      editor.change(content);
      candidates.reset(content);
      throw error;
    }
    attachmentsRef.current.clear();
  });
}
