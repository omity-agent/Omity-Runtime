import { useEffect, useEffectEvent, useRef } from "react";

import { localize } from "../../i18n";
import { type ComposerDraftTarget, flushComposerDraft } from "../composerDrafts";
import { reportError, reportPromiseErrors } from "../errors";
import { DraftSaver } from "../scheduling/draftSaver";
import { useLiveState } from "./liveState";

export function nextDraftRevision(revision: number) {
  if (revision >= Number.MAX_SAFE_INTEGER) {
    throw new Error(localize("diagnostics:drafts.revisionOverflow"));
  }
  return revision + 1;
}

export function useDraftLoad<T>(load: () => Promise<T>, restore: (loaded: T) => void) {
  const apply = useEffectEvent(restore);
  useEffect(() => {
    let current = true;
    async function restoreIfCurrent() {
      const loaded = await load();
      if (current) apply(loaded);
    }
    reportPromiseErrors(restoreIfCurrent());
    return () => {
      current = false;
    };
  }, [load]);
}

export function useDraftPersistence<T>(
  target: ComposerDraftTarget,
  delayMs: number,
  initial: () => T,
  serialize: (value: T) => string,
  retain: (value: T, revision: number) => string = serialize,
) {
  const [snapshot, state] = useLiveState(() => ({ value: initial(), revision: 0, loading: true })),
    saverRef = useRef<DraftSaver>(null),
    commit = useEffectEvent(() => {
      const { value, revision } = state.read();
      if (target.kind !== "fork" && revision === 0) return;
      if (!flushComposerDraft(target, serialize(value), revision)) {
        reportError(new Error(localize("diagnostics:drafts.saveFailed")));
      }
    });
  useEffect(() => {
    const saver = new DraftSaver(target, delayMs, reportError),
      controller = new AbortController(),
      { signal } = controller,
      onVisibility = () => {
        if (document.visibilityState === "hidden") commit();
      };
    saverRef.current = saver;
    window.addEventListener("pagehide", () => commit(), { signal });
    if (target.kind === "new")
      document.addEventListener("visibilitychange", onVisibility, { signal });
    return () => {
      controller.abort();
      saverRef.current = null;
      reportPromiseErrors(saver.flush());
    };
  }, [delayMs, target]);

  function scheduleCurrent() {
    const { value, revision } = state.read();
    if (target.kind === "fork" || (target.kind === "new" && revision > 0)) {
      saverRef.current?.schedule(serialize(value), revision);
    }
  }
  return {
    ...snapshot,
    read: state.read,
    restore(value: T, revision: number) {
      state.set({ value, revision, loading: false });
      if (target.kind === "new") scheduleCurrent();
    },
    change: (value: T) => {
      const current = state.read();
      if (Object.is(value, current.value)) return;
      const revision = nextDraftRevision(current.revision),
        content = retain(value, revision);
      state.set({ ...current, value, revision });
      saverRef.current?.schedule(content, revision);
    },
    replace(value: T) {
      const current = state.read();
      saverRef.current?.discardPending();
      retain(value, current.revision);
      state.set({ ...current, value });
    },
    discardPending: () => saverRef.current?.discardPending(),
    async flush() {
      scheduleCurrent();
      await saverRef.current?.flush();
    },
  };
}
