import { useEffect, useEffectEvent, useRef } from "react";

import { initialAttachmentTexts } from "../../../../contracts/composition/attachments";
import {
  emptyPreparation,
  type SessionPreparation,
} from "../../../../contracts/composition/preparation";
import type { InitialMessagePair } from "../../../../contracts/composition/submission";
import { claimShortId } from "../../../../domain/session/shortId";
import { usePendingAttachments } from "../drafts/pendingAttachments";
import { useDraftLoad, useDraftPersistence } from "../drafts/persistence";
import { reportPromiseErrors } from "../errors";
import type { AppSettings } from "../queries";
import { restorePreparation, retainFiles, retainPreparation } from "./browserSnapshot";

const target = { kind: "new" } as const;
type DraftUpdate =
  Partial<SessionPreparation> | ((current: SessionPreparation) => Partial<SessionPreparation>);

function draftEditor(draft: SessionPreparation = emptyPreparation()) {
  return {
    draft,
    pendingPairId: claimShortId((candidate) => !draft.pairs.some(({ id }) => id === candidate)),
  };
}

export function useNewSessionDraft(
  { attachments, cwd, frontend }: AppSettings,
  initialWorkspace?: string,
) {
  const defaultWorkspace = initialWorkspace ?? cwd,
    editor = useDraftPersistence(
      target,
      frontend.draftSaveDelayMs,
      draftEditor,
      ({ draft }) => JSON.stringify(draft),
      ({ draft }, revision) => retainPreparation(draft, revision),
    ),
    {
      value: { draft, pendingPairId },
      loading,
      revision,
      read,
    } = editor,
    attachmentsRef = usePendingAttachments(attachments),
    filesPendingRef = useRef(Promise.resolve());
  useDraftLoad(restorePreparation, (loaded) => {
    attachmentsRef.current.restore(loaded.attachments);
    editor.restore(draftEditor(loaded.draft), loaded.revision);
  });

  function update(change: DraftUpdate, append = false) {
    const current = read().value,
      next = {
        ...current.draft,
        workspace: current.draft.workspace ?? defaultWorkspace,
        ...(typeof change === "function" ? change(current.draft) : change),
      };
    editor.change(append ? draftEditor(next) : { ...current, draft: next });
  }

  const inheritWorkspace = useEffectEvent((workspace: string) => {
    if (read().value.draft.workspace === undefined) update({ workspace });
  });
  useEffect(() => {
    if (!loading && initialWorkspace) inheritWorkspace(initialWorkspace);
  }, [initialWorkspace, loading]);

  return {
    attachmentsRef,
    draft,
    loading,
    pendingPairId,
    revision,
    update,
    workspace: draft.workspace ?? defaultWorkspace,
    updateMessage: (message: string) => {
      if (message !== read().value.draft.message) update({ message });
    },
    changePair: (id: string, next: Partial<InitialMessagePair>) => {
      update(({ pairs }) => ({
        pairs: pairs.map((item) => (item.id === id ? { ...item, ...next } : item)),
      }));
    },
    removePair(id: string) {
      update(({ pairs }) => ({ pairs: pairs.filter((item) => item.id !== id) }));
    },
    appendPair(user: string) {
      const { draft: current, pendingPairId: id } = read().value;
      update({ message: "", pairs: [...current.pairs, { assistant: "", id, user }] }, true);
    },
    pasteFiles: (files: File[]) => {
      const { pairs, message } = read().value.draft,
        texts = initialAttachmentTexts(pairs, message),
        placeholders = attachmentsRef.current.paste(files, texts);
      if (placeholders) {
        filesPendingRef.current = retainFiles(
          attachmentsRef.current.values([...texts, placeholders]),
        );
        reportPromiseErrors(filesPendingRef.current);
      }
      return placeholders;
    },
    async flush() {
      await Promise.all([editor.flush(), filesPendingRef.current]);
    },
    async clear(submittedRevision: number) {
      const current = read();
      if (current.revision !== submittedRevision) return;
      editor.replace(draftEditor(emptyPreparation(current.value.draft)));
      attachmentsRef.current.clear();
      await retainFiles([]);
    },
  };
}
