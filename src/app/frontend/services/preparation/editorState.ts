import { useEffect, useEffectEvent, useRef, useState } from "react";

import { initialAttachmentTexts } from "../../../../contracts/composition/attachments";
import {
  type EditablePair,
  emptyPreparation,
  type SessionPreparation,
} from "../../../../contracts/composition/preparation";
import type { InitialMessagePair } from "../../../../contracts/composition/submission";
import { claimShortId } from "../../../../domain/session/shortId";
import { usePendingAttachments } from "../drafts/pendingAttachments";
import { nextDraftRevision, useDraftPersistence } from "../drafts/persistence";
import { reportPromiseErrors } from "../errors";
import type { AppSettings } from "../queries";
import { restorePreparation, retainFiles, retainPreparation } from "./browserSnapshot";
const target = { kind: "new" } as const;
type DraftUpdate =
  Partial<SessionPreparation> | ((current: SessionPreparation) => Partial<SessionPreparation>);
function draftEditor(draft: SessionPreparation) {
  return {
    draft,
    pendingPairId: claimShortId((candidate) => !draft.pairs.some(({ id }) => id === candidate)),
  };
}
export function useNewSessionDraft(
  { attachments, cwd, frontend }: AppSettings,
  initialWorkspace?: string,
) {
  "use no memo";
  const defaultWorkspace = initialWorkspace ?? cwd,
    [editor, setEditor] = useState(() => draftEditor(emptyPreparation())),
    { draft } = editor,
    [loading, setLoading] = useState(true),
    [revision, setRevision] = useState(0),
    {
      valueRef: editorRef,
      revisionRef,
      saverRef,
    } = useDraftPersistence(target, frontend.draftSaveDelayMs, editor, (value) =>
      JSON.stringify(value.draft),
    ),
    attachmentsRef = usePendingAttachments(attachments),
    filesPendingRef = useRef(Promise.resolve());
  useEffect(() => {
    let current = true;
    const load = async () => {
      const loaded = await restorePreparation();
      if (!current) {
        return;
      }
      attachmentsRef.current.restore(loaded.attachments);
      editorRef.current = draftEditor(loaded.draft);
      revisionRef.current = loaded.revision;
      setEditor(editorRef.current);
      setRevision(loaded.revision);
      setLoading(false);
      if (loaded.revision > 0) {
        saverRef.current?.schedule(JSON.stringify(loaded.draft), loaded.revision);
      }
    };
    reportPromiseErrors(load());
    return () => {
      current = false;
    };
  }, [attachmentsRef, editorRef, revisionRef, saverRef]);
  const update = (change: DraftUpdate, append = false) => {
      const nextRevision = nextDraftRevision(revisionRef.current),
        current = editorRef.current.draft,
        next = {
          ...current,
          workspace: current.workspace ?? defaultWorkspace,
          ...(typeof change === "function" ? change(current) : change),
        },
        content = retainPreparation(next, nextRevision);
      editorRef.current = append ? draftEditor(next) : { ...editorRef.current, draft: next };
      revisionRef.current = nextRevision;
      setEditor(editorRef.current);
      setRevision(nextRevision);
      saverRef.current?.schedule(content, nextRevision);
    },
    updateMessage = (message: string) => {
      if (message !== editorRef.current.draft.message) {
        update({ message });
      }
    },
    changePair = (id: string, next: Partial<InitialMessagePair>) => {
      update(({ pairs }) => ({
        pairs: pairs.map((item) => (item.id === id ? { ...item, ...next } : item)),
      }));
    },
    removePair = (id: string) => {
      update(({ pairs }) => ({ pairs: pairs.filter((item) => item.id !== id) }));
    },
    appendPair = (user: string) => {
      const { draft: current, pendingPairId: id } = editorRef.current,
        pair: EditablePair = { assistant: "", id, user };
      update({ message: "", pairs: [...current.pairs, pair] }, true);
    },
    pasteFiles = (files: File[]) => {
      const { pairs, message } = editorRef.current.draft,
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
    flush = async () => {
      if (revisionRef.current > 0) {
        saverRef.current?.schedule(JSON.stringify(editorRef.current.draft), revisionRef.current);
      }
      await Promise.all([saverRef.current?.flush(), filesPendingRef.current]);
    },
    clear = async (submittedRevision: number) => {
      if (revisionRef.current !== submittedRevision) {
        return;
      }
      saverRef.current?.discardPending();
      editorRef.current = draftEditor(emptyPreparation(editorRef.current.draft));
      retainPreparation(editorRef.current.draft, revisionRef.current);
      setEditor(editorRef.current);
      attachmentsRef.current.clear();
      await retainFiles([]);
    };
  const inheritWorkspace = useEffectEvent((workspace: string) => {
    if (editorRef.current.draft.workspace === undefined) update({ workspace });
  });
  useEffect(() => {
    if (!loading && initialWorkspace) inheritWorkspace(initialWorkspace);
  }, [initialWorkspace, loading]);
  return {
    appendPair,
    attachmentsRef,
    changePair,
    clear,
    draft,
    flush,
    loading,
    pasteFiles,
    pendingPairId: editor.pendingPairId,
    removePair,
    revision,
    update,
    updateMessage,
    workspace: draft.workspace ?? defaultWorkspace,
  };
}
