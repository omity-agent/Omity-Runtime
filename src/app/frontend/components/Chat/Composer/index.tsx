import { useCallback } from "react";
import { useTranslation } from "react-i18next";

import { usePendingAttachments } from "../../../services/drafts/pendingAttachments";
import { MarkdownEditor } from "../MarkdownEditor";
import { useMessageCandidates } from "../MarkdownEditor/candidateBrowsing";
import { composerDock, composerInput, composerLayout } from "./arrangement";
import { AskUserPrompt } from "./AskUser/Prompt";
import { useQuestionAnswerState } from "./AskUser/state";
import { Actions } from "./controls";
import { useComposerDraft } from "./hooks/editing";
import { useComposerSubmit } from "./hooks/submission";
import type { ComposerProps } from "./props";
const emptyPredictions: readonly string[] = [];
export function Composer({
  disabled,
  attachmentSettings,
  availableProfiles,
  cacheHitWarningRatio,
  currentProfile,
  draft,
  draftSaveDelayMs,
  draftTarget,
  userMessages,
  predictions = emptyPredictions,
  controlDisabled = false,
  deleteDisabled = false,
  profileChangeDisabled = false,
  profileChangePending = false,
  sessionStatus,
  stepAvailable = false,
  usage,
  onControl,
  onDelete,
  onAnswer,
  onProfileChange,
  onSend,
  askUser,
}: ComposerProps) {
  "use no memo";
  const { t } = useTranslation("conversation"),
    answerState = useQuestionAnswerState(askUser?.callId),
    attachmentsRef = usePendingAttachments(attachmentSettings),
    editor = useComposerDraft({ draft, draftSaveDelayMs, draftTarget }),
    { flush, loading, saverRef, target: stableDraftTarget } = editor,
    candidates = useMessageCandidates(editor.content, editor.change, userMessages, predictions),
    {
      handleChange: handleContentChange,
      content: input,
      contentRef: inputRef,
      handleNavigate: navigate,
    } = candidates,
    handleControl = useCallback(
      async (control: Parameters<NonNullable<ComposerProps["onControl"]>>[0]) => {
        if (control !== "force_pause") {
          await flush();
        }
        await onControl?.(control);
      },
      [flush, onControl],
    ),
    handleDelete = useCallback(async () => {
      saverRef.current?.discardPending();
      await onDelete?.();
    }, [onDelete, saverRef]),
    { submitting, submitDisabled, handleFormSubmit, handleSubmit } = useComposerSubmit({
      answerState,
      askUser,
      attachmentsRef,
      candidates,
      disabled: disabled || loading,
      editor,
      onAnswer,
      onSend,
    }),
    pasteFiles = useCallback(
      (files: File[]) => attachmentsRef.current.paste(files, [inputRef.current]),
      [attachmentsRef, inputRef],
    ),
    editorDisabled = disabled || loading || submitting;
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
              onPasteFiles={attachmentSettings ? pasteFiles : undefined}
              onSubmit={handleSubmit}
              placeholder={t("messagePlaceholder")}
              value={input}
            />
          )}
        </div>
        <Actions
          availableProfiles={availableProfiles}
          cacheHitWarningRatio={cacheHitWarningRatio}
          controlDisabled={controlDisabled || loading || submitting}
          currentProfile={currentProfile}
          deleteDisabled={deleteDisabled}
          profileChangeDisabled={profileChangeDisabled || loading || submitting}
          profileChangePending={profileChangePending}
          sessionId={stableDraftTarget.kind === "session" ? stableDraftTarget.sessionId : undefined}
          sessionStatus={sessionStatus}
          stepAvailable={stepAvailable}
          submitLabel={askUser ? t("answer") : t("send")}
          submitDisabled={submitDisabled}
          usage={usage}
          onControl={onControl ? handleControl : undefined}
          onDelete={onDelete ? handleDelete : undefined}
          onProfileChange={onProfileChange}
        />
      </div>
    </form>
  );
}
