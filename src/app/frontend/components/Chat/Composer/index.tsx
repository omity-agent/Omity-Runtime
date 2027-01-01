import { useTranslation } from "react-i18next";

import { usePredictions, useUserMessages } from "../../../services/queries";
import { MarkdownEditor } from "../MarkdownEditor";
import { useMessageCandidates } from "../MarkdownEditor/candidateBrowsing";
import { composerDock, composerInput, composerLayout } from "./arrangement";
import { AskUserPrompt } from "./AskUser/Prompt";
import { useQuestionAnswerState } from "./AskUser/state";
import { Actions } from "./controls";
import { useComposerActions } from "./hooks/commands";
import { useComposerDraft } from "./hooks/editing";
import type { ComposerProps } from "./props";
const emptyPredictions: readonly string[] = [];
export function Composer({ settings, actions, target, usage }: ComposerProps) {
  const { t } = useTranslation("conversation"),
    session = target.kind === "session" ? target.session : undefined,
    { busy } = actions,
    askUser = session?.askUser,
    userMessages = useUserMessages(),
    predictions =
      usePredictions(session?.status === "idle" ? session.id : undefined) ?? emptyPredictions,
    answerState = useQuestionAnswerState(askUser?.callId),
    editor = useComposerDraft({
      draft: target.kind === "fork" ? target.draft : undefined,
      draftSaveDelayMs: settings.frontend.draftSaveDelayMs,
      draftTarget:
        target.kind === "fork" ? target.page : { kind: "session", sessionId: target.session.id },
    }),
    candidates = useMessageCandidates(editor.content, editor.change, userMessages, predictions),
    { handleChange: handleContentChange, content: input, handleNavigate: navigate } = candidates,
    {
      submitting,
      submitDisabled,
      handleFormSubmit,
      handleSubmit,
      handleControl,
      handleDelete,
      pasteFiles,
    } = useComposerActions({
      answerState,
      attachments: settings.attachments,
      candidates,
      editor,
      session,
      actions,
    }),
    editorDisabled = busy || editor.loading || submitting;
  return (
    <form className={composerDock} onSubmit={handleFormSubmit}>
      <div className={composerLayout}>
        <div className={composerInput}>
          {askUser ? (
            <AskUserPrompt
              note={answerState.note}
              onNoteChange={answerState.handleNoteChange}
              onOptionsChange={answerState.handleOptionsChange}
              onSubmit={handleSubmit}
              question={askUser}
              selectedOptions={answerState.options}
            />
          ) : (
            <MarkdownEditor
              disabled={editorDisabled}
              onChange={handleContentChange}
              onNavigate={navigate}
              onPasteFiles={pasteFiles}
              onSubmit={handleSubmit}
              placeholder={t("messagePlaceholder")}
              value={input}
            />
          )}
        </div>
        <Actions
          settings={settings}
          session={session}
          disabled={editorDisabled}
          busy={busy}
          submitLabel={askUser ? t("answer") : t("send")}
          submitDisabled={submitDisabled}
          usage={usage}
          onControl={handleControl}
          onDelete={handleDelete}
        />
      </div>
    </form>
  );
}
