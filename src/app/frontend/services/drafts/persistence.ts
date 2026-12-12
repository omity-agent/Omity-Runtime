import { useEffect, useEffectEvent, useRef } from "react";

import { localize } from "../../i18n";
import { type ComposerDraftTarget, flushComposerDraft } from "../composerDrafts";
import { reportError, reportPromiseErrors } from "../errors";
import { DraftSaver } from "../scheduling/draftSaver";
export function nextDraftRevision(revision: number) {
  if (revision >= Number.MAX_SAFE_INTEGER) {
    throw new Error(localize("diagnostics:drafts.revisionOverflow"));
  }
  return revision + 1;
}
export function useDraftPersistence<T>(
  target: ComposerDraftTarget,
  delayMs: number | undefined,
  initial: T,
  serialize: (value: T) => string,
) {
  const valueRef = useRef(initial),
    revisionRef = useRef(0),
    saverRef = useRef<DraftSaver | undefined>(undefined),
    commit = useEffectEvent(() => {
      const revision = revisionRef.current;
      if (target.kind !== "fork" && revision === 0) {
        return;
      }
      if (!flushComposerDraft(target, serialize(valueRef.current), revision)) {
        reportError(new Error(localize("diagnostics:drafts.saveFailed")));
      }
    });
  useEffect(() => {
    if (delayMs === undefined) {
      return undefined;
    }
    const saver = new DraftSaver(target, delayMs, reportError);
    saverRef.current = saver;
    return () => {
      saverRef.current = undefined;
      reportPromiseErrors(saver.flush());
    };
  }, [delayMs, target]);
  useEffect(() => {
    const flush = () => commit(),
      onVisibility = () => {
        if (document.visibilityState === "hidden") {
          commit();
        }
      };
    window.addEventListener("pagehide", flush);
    if (target.kind === "new") {
      document.addEventListener("visibilitychange", onVisibility);
    }
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [target.kind]);
  return { revisionRef, saverRef, valueRef };
}
