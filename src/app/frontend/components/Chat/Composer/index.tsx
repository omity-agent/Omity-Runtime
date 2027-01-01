import { useTranslation } from "react-i18next";

import { MarkdownEditor } from "../MarkdownEditor";
import { composerDock, composerInput, composerLayout } from "./arrangement";
import { AskUserPrompt } from "./AskUser/Prompt";
import { Actions } from "./controls";
import { useComposerActions } from "./hooks/commands";
import type { ComposerProps } from "./props";

export function Composer(props: ComposerProps) {
  const { t } = useTranslation("conversation"),
    { settings, usage, actions } = props,
    {
      session,
      answerState,
      candidates,
      disabled,
      handleSubmit,
      handleFormSubmit,
      handleControl,
      handleDelete,
      pasteFiles,
      submitDisabled,
    } = useComposerActions(props),
    askUser = session?.askUser;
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
              disabled={disabled}
              onChange={candidates.handleChange}
              onNavigate={candidates.handleNavigate}
              onPasteFiles={pasteFiles}
              onSubmit={handleSubmit}
              placeholder={t("messagePlaceholder")}
              value={candidates.content}
            />
          )}
        </div>
        <Actions
          settings={settings}
          session={session}
          disabled={disabled}
          busy={actions.busy}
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
