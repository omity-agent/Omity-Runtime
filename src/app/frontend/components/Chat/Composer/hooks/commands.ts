import { answerTool, type SessionInfo } from "../../../../services/client";
import { usePendingAttachments } from "../../../../services/drafts/pendingAttachments";
import { useFormSubmission } from "../../../../services/drafts/useFormSubmission";
import { createOptimisticUser } from "../../../../services/transcript/optimistic";
import type { useMessageCandidates } from "../../MarkdownEditor/candidateBrowsing";
import type { useQuestionAnswerState } from "../AskUser/state";
import type { ComposerProps } from "../props";
import type { useComposerDraft } from "./editing";
export function useComposerActions({
  answerState,
  session,
  attachments,
  candidates,
  editor,
  actions,
}: {
  session?: SessionInfo;
  attachments: ComposerProps["settings"]["attachments"];
  actions: ComposerProps["actions"];
  answerState: ReturnType<typeof useQuestionAnswerState>;
  candidates: ReturnType<typeof useMessageCandidates>;
  editor: ReturnType<typeof useComposerDraft>;
}) {
  const { note, options } = answerState,
    attachmentsRef = usePendingAttachments(attachments),
    askUser = session?.askUser,
    ready = askUser
      ? askUser.kind !== "choice" || options.length > 0 || Boolean(note.trim())
      : Boolean(candidates.content.trim());
  const form = useFormSubmission(!actions.busy && !editor.loading && ready, async () => {
    if (session && askUser) {
      await answerTool(
        session.id,
        askUser.callId,
        askUser.kind === "choice"
          ? { kind: "choice", note, options }
          : { answer: note, kind: "open_ended" },
      );
      answerState.clear();
      return;
    }
    const { revisionRef, saverRef } = editor,
      content = candidates.contentRef.current;
    if (!content.trim()) {
      return;
    }
    const sending = actions.send({
      optimistic: createOptimisticUser(content),
      draftRevision: revisionRef.current,
      attachments: attachmentsRef.current.values([content]),
    });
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
  return {
    ...form,
    pasteFiles: (files: File[]) =>
      attachmentsRef.current.paste(files, [candidates.contentRef.current]),
    handleControl: async (command: Parameters<typeof actions.control>[0]) => {
      if (command !== "force_pause") await editor.flush();
      await actions.control(command);
    },
    handleDelete: async () => {
      editor.saverRef.current?.discardPending();
      await actions.remove();
    },
  };
}
