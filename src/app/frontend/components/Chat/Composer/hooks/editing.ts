import { useCallback, useState } from "react";

import { readComposerDraft } from "../../../../services/composerDrafts";
import { useDraftLoad, useDraftPersistence } from "../../../../services/drafts/persistence";
import type { ComposerProps } from "../props";

export function useComposerDraft(source: ComposerProps["target"], delayMs: number) {
  const [target] = useState(() =>
      source.kind === "fork"
        ? source.page
        : { kind: "session" as const, sessionId: source.session.id },
    ),
    fallback = source.kind === "fork" ? (source.draft ?? "") : "",
    editor = useDraftPersistence(target, delayMs, () => fallback, String),
    load = useCallback(() => readComposerDraft(target, fallback), [target, fallback]);
  useDraftLoad(load, ({ content, revision }) => editor.restore(content, revision));
  return editor;
}
