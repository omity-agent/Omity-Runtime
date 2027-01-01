import { type ForkPage, pagePath } from "../route";
import {
  beaconComposerDraft,
  beaconPreparationDraft,
  loadComposerDraft,
  saveComposerDraft,
  savePreparationDraft,
} from "./client";
export type ComposerDraftTarget =
  ForkPage | { kind: "new" } | { kind: "session"; sessionId: string };
export async function readComposerDraft(
  target: Exclude<ComposerDraftTarget, { kind: "new" }>,
  fallback: string,
) {
  if (target.kind !== "fork") {
    const draft = await loadComposerDraft(target.sessionId);
    return {
      content: draft.content ?? fallback,
      revision: draft.revision,
    };
  }
  return {
    content: globalThis.sessionStorage.getItem(storageKey(target)) ?? fallback,
    revision: 0,
  };
}
export function writeComposerDraft(target: ComposerDraftTarget, content: string, revision: number) {
  if (target.kind === "session") {
    return saveComposerDraft(target.sessionId, content, revision);
  }
  if (target.kind === "new") {
    return savePreparationDraft(content, revision);
  }
  globalThis.sessionStorage.setItem(storageKey(target), content);
  return Promise.resolve({ revision: 0 });
}
export function flushComposerDraft(target: ComposerDraftTarget, content: string, revision: number) {
  if (target.kind !== "fork") {
    return target.kind === "session"
      ? beaconComposerDraft(target.sessionId, content, revision)
      : beaconPreparationDraft(content, revision);
  }
  globalThis.sessionStorage.setItem(storageKey(target), content);
  return true;
}
export function clearTemporaryComposerDraft(target: ForkPage) {
  globalThis.sessionStorage.removeItem(storageKey(target));
}
function storageKey(target: ForkPage) {
  return `omity:composer:${pagePath(target)}`;
}
