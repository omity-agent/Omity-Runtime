import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";

import type { PendingAttachment } from "../../../../contracts/composition/submission";
import type { PlaybackControl } from "../../../../domain/session/control";
import { localize } from "../../i18n";
import { type ForkPage, forkPage, sessionPage, type usePageRouting } from "../../route";
import {
  deleteSession,
  loadComposerDraft,
  materializeFork,
  saveComposerDraft,
  setControl,
} from "../client";
import {
  clearTemporaryComposerDraft,
  composerDraftKey,
  readComposerDraft,
} from "../composerDrafts";
import { nextDraftRevision } from "../drafts/persistence";
import { sessionDirectory } from "../events/sessionDirectory";
import type { OptimisticUser } from "./optimistic";
type SubmitMessage = (
  optimistic: OptimisticUser,
  draftRevision: number,
  attachments: PendingAttachment[],
) => Promise<void>;
type ForkAction =
  | { kind: "control"; value: PlaybackControl }
  | { kind: "discard" }
  | {
      kind: "send";
      optimistic: OptimisticUser;
      draftRevision: number;
      attachments: PendingAttachment[];
    };
export function usePendingFork({
  captureNavigation,
  navigate,
  page,
  submit,
}: Pick<ReturnType<typeof usePageRouting>, "captureNavigation" | "navigate"> & {
  page?: ForkPage;
  submit: SubmitMessage;
}) {
  const queryClient = useQueryClient(),
    [action, setAction] = useState<ForkAction>(),
    locked = useRef(false),
    materialized = useRef(new Map<string, string>());
  async function run(next: ForkAction) {
    if (!page) {
      throw new Error(localize("diagnostics:fork.pendingSessionMissing"));
    }
    if (locked.current) {
      throw new Error(localize("diagnostics:fork.actionInProgress"));
    }
    const canNavigate = captureNavigation(page),
      key = composerDraftKey(page),
      sessions = materialized.current;
    let sessionId = sessions.get(key);
    locked.current = true;
    setAction(next);
    try {
      if (next.kind === "discard") {
        if (sessionId !== undefined) {
          sessionDirectory(queryClient).apply(await deleteSession(sessionId));
        }
        sessionId = page.sourceSessionId;
      } else {
        if (sessionId === undefined) {
          const result = await materializeFork(page.sourceSessionId, page.point);
          sessionId = result.session.id;
          sessions.set(key, sessionId);
          sessionDirectory(queryClient).apply(result);
        }
        if (next.kind === "control") {
          await transferDraft(page, sessionId);
          await setControl(sessionId, next.value);
        } else {
          await submit({ ...next.optimistic, sessionId }, next.draftRevision, next.attachments);
        }
      }
      sessions.delete(key);
      clearTemporaryComposerDraft(page);
      if (canNavigate()) {
        navigate(sessionPage(sessionId), true);
      }
    } finally {
      locked.current = false;
      setAction(undefined);
    }
  }
  return {
    begin: (sourceSessionId: string, point: ForkPage["point"]) => {
      if (!page && !locked.current) {
        materialized.current.clear();
      }
      navigate(forkPage(sourceSessionId, point), page !== undefined);
    },
    busy: page !== undefined && action !== undefined,
    control: (value: PlaybackControl) => run({ kind: "control", value }),
    discard: () => run({ kind: "discard" }),
    pendingMessage:
      action?.kind === "send" && page && action.optimistic.sessionId === composerDraftKey(page)
        ? action.optimistic
        : null,
    send: (...[optimistic, draftRevision, attachments]: Parameters<SubmitMessage>) =>
      run({ attachments, draftRevision, kind: "send", optimistic }),
  };
}
async function transferDraft(page: ForkPage, sessionId: string) {
  const [draft, current] = await Promise.all([
    readComposerDraft(page, ""),
    loadComposerDraft(sessionId),
  ]);
  await saveComposerDraft(
    sessionId,
    draft.content,
    Math.max(nextDraftRevision(current.revision), draft.revision),
  );
}
