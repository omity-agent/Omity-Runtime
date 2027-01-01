import { useEffect, useState } from "react";

import {
  type ComposerDraftTarget,
  readComposerDraft,
  writeComposerDraft,
} from "../../../../services/composerDrafts";
import { nextDraftRevision, useDraftPersistence } from "../../../../services/drafts/persistence";
import { reportPromiseErrors } from "../../../../services/errors";
export function useComposerDraft({
  draft,
  draftSaveDelayMs,
  draftTarget,
}: {
  draft?: string;
  draftSaveDelayMs: number;
  draftTarget: Exclude<ComposerDraftTarget, { kind: "new" }>;
}) {
  const [target] = useState(draftTarget),
    [content, setContent] = useState(draft ?? ""),
    [loading, setLoading] = useState(true),
    {
      valueRef: contentRef,
      revisionRef,
      saverRef,
    } = useDraftPersistence(target, draftSaveDelayMs, content, String);
  useEffect(() => {
    let current = true;
    const load = async () => {
      const loaded = await readComposerDraft(target, draft ?? "");
      if (current) {
        revisionRef.current = loaded.revision;
        contentRef.current = loaded.content;
        setContent(loaded.content);
        setLoading(false);
      }
    };
    reportPromiseErrors(load());
    return () => {
      current = false;
    };
  }, [draft, target, revisionRef, contentRef]);
  const flush = async () => {
      await saverRef.current?.flush();
      if (target.kind !== "session") {
        await writeComposerDraft(target, contentRef.current, revisionRef.current);
      }
    },
    replace = (value: string) => {
      contentRef.current = value;
      setContent(value);
    },
    change = (value: string) => {
      if (value !== contentRef.current) {
        revisionRef.current = nextDraftRevision(revisionRef.current);
        replace(value);
        saverRef.current?.schedule(value, revisionRef.current);
      }
    };
  return { change, content, flush, loading, replace, revisionRef, saverRef };
}
