import { answerTool } from "../../../../services/client";
import { usePendingAttachments } from "../../../../services/drafts/pendingAttachments";
import { useFormSubmission } from "../../../../services/drafts/useFormSubmission";
import { usePredictions, useUserMessages } from "../../../../services/queries";
import { createOptimisticUser } from "../../../../services/transcript/optimistic";
import { useMessageCandidates } from "../../MarkdownEditor/candidateBrowsing";
import { useQuestionAnswerState } from "../AskUser/state";
import type { ComposerProps } from "../props";
import { useComposerDraft } from "./editing";

export function useComposerActions({ settings, actions, target }: ComposerProps) {
  const session = target.kind === "session" ? target.session : undefined,
    askUser = session?.askUser,
    answerState = useQuestionAnswerState(askUser?.callId),
    { note, options } = answerState,
    editor = useComposerDraft(target, settings.frontend.draftSaveDelayMs),
    messages = useUserMessages(),
    predictions = usePredictions(session?.status === "idle" ? session.id : undefined),
    candidates = useMessageCandidates(editor.value, editor.change, messages, predictions),
    attachmentsRef = usePendingAttachments(settings.attachments),
    blocked = actions.busy || editor.loading,
    ready = askUser
      ? askUser.kind !== "choice" || options.length > 0 || Boolean(note.trim())
      : Boolean(candidates.content.trim());
  const form = useFormSubmission(!blocked && ready, async () => {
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
    const { value, revision } = editor.read(),
      content = candidates.read(value);
    if (!content.trim()) {
      return;
    }
    const sending = actions.send({
      optimistic: createOptimisticUser(content),
      draftRevision: revision,
      attachments: attachmentsRef.current.values([content]),
    });
    editor.replace("");
    candidates.reset();
    try {
      await sending;
    } catch (error) {
      editor.change(content);
      throw error;
    }
    attachmentsRef.current.clear();
  });
  return {
    ...form,
    answerState,
    candidates,
    disabled: blocked || form.submitting,
    session,
    pasteFiles: (files: File[]) =>
      attachmentsRef.current.paste(files, [candidates.read(editor.read().value)]),
    handleControl: async (command: Parameters<typeof actions.control>[0]) => {
      if (command !== "force_pause") await editor.flush();
      await actions.control(command);
    },
    handleDelete: async () => {
      editor.discardPending();
      await actions.remove();
    },
  };
}
