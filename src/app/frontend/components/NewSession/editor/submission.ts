import { initialAttachmentTexts } from "../../../../../contracts/composition/attachments";
import type { Navigation } from "../../../route";
import { useFormSubmission } from "../../../services/drafts/useFormSubmission";
import type { useNewSessionDraft } from "../../../services/preparation/editorState";
import { useCreateSession } from "../../../services/preparation/newSession";
import { useUserMessages } from "../../../services/queries";
import { usePreparationCandidates } from "../../Chat/MarkdownEditor/candidateBrowsing";
import type { useSessionPreferences } from "../options/preferences";

export function useSessionCreation(
  preparation: ReturnType<typeof useNewSessionDraft>,
  selection: ReturnType<typeof useSessionPreferences>,
  navigation: Navigation,
) {
  const { attachmentsRef, changePair, draft, pendingPairId, revision, workspace } = preparation,
    create = useCreateSession(preparation, navigation),
    { bind, reset } = usePreparationCandidates(useUserMessages()),
    latest = bind(pendingPairId, draft.message, preparation.updateMessage),
    pairs = draft.pairs.map(({ assistant, id, user }) => ({
      assistant: bind(`${id}:assistant`, assistant, (content) =>
        changePair(id, { assistant: content }),
      ),
      id,
      user: bind(id, user, (content) => changePair(id, { user: content })),
    })),
    history = pairs.map(({ assistant, user }) => ({
      assistant: assistant.content,
      user: user.content,
    })),
    message = latest.content,
    texts = initialAttachmentTexts(history, message),
    ready = selection.valid && Boolean(workspace.trim()) && texts.every((text) => text.trim()),
    form = useFormSubmission(ready, () =>
      create(
        {
          ...selection.submission(),
          draftRevision: revision > 0 ? revision : undefined,
          history,
          message,
        },
        attachmentsRef.current.values(texts),
      ),
    );
  return {
    handleFormSubmit: form.handleFormSubmit,
    inputs: {
      latest,
      pairs,
      onAppend() {
        preparation.appendPair(message);
        reset(pendingPairId);
      },
      onRemove(id: string) {
        preparation.removePair(id);
        reset(id);
        reset(`${id}:assistant`);
      },
      onPasteFiles: preparation.pasteFiles,
      onSubmit: form.handleSubmit,
      submitDisabled: form.submitDisabled,
      submitting: form.submitting,
    },
  };
}
