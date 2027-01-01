import {
  type MutationState,
  useMutation,
  useMutationState,
  useQueryClient,
} from "@tanstack/react-query";

import type { ControlCommand } from "../../../../domain/session/control";
import { localize } from "../../i18n";
import { type ForkPage, type Navigation, pagePath, sessionPage } from "../../route";
import {
  deleteSession,
  loadComposerDraft,
  materializeFork,
  saveComposerDraft,
  setControl,
} from "../client";
import { clearTemporaryComposerDraft, readComposerDraft } from "../composerDrafts";
import { nextDraftRevision } from "../drafts/persistence";
import { sessionDirectory } from "../events/sessionDirectory";
import { type Submission, submitMessage } from "./submissions";

type ForkAction =
  | { kind: "control"; value: ControlCommand }
  | { kind: "discard" }
  | { kind: "send"; submission: Submission };

export function usePendingFork(page: ForkPage, { captureNavigation, navigate }: Navigation) {
  const client = useQueryClient(),
    directory = sessionDirectory(client),
    key = pagePath(page),
    mutationKey = ["fork", key],
    [pending] = useMutationState<MutationState<string, Error, ForkAction>>({
      filters: { mutationKey, status: "pending" },
    }),
    { mutateAsync } = useMutation({
      mutationKey,
      retry: false,
      mutationFn: async (next: ForkAction) => {
        const previous = directory.unfinishedForks.get(key);
        let sessionId = page.sourceSessionId;
        if (next.kind === "discard") {
          if (previous) directory.apply(await deleteSession(previous.branch));
        } else {
          if (previous) {
            sessionId = previous.branch;
          } else {
            const result = await materializeFork(page.sourceSessionId, page.point);
            sessionId = result.session.id;
            directory.apply(result);
            directory.unfinishedForks.set(key, { source: page.sourceSessionId, branch: sessionId });
          }
          if (next.kind === "control") {
            await transferDraft(page, sessionId);
            await setControl(sessionId, next.value);
          } else {
            await submitMessage(client, sessionId, next.submission);
          }
        }
        directory.unfinishedForks.delete(key);
        clearTemporaryComposerDraft(page);
        return sessionId;
      },
    });
  async function run(next: ForkAction) {
    if (client.isMutating({ mutationKey }))
      throw new Error(localize("diagnostics:fork.actionInProgress"));
    const canNavigate = captureNavigation(page),
      sessionId = await mutateAsync(next);
    if (canNavigate()) navigate(sessionPage(sessionId), true);
  }
  const action = pending?.variables;
  return {
    pendingMessage: action?.kind === "send" ? action.submission.optimistic : undefined,
    actions: {
      busy: action !== undefined,
      control: (value: ControlCommand) => run({ kind: "control", value }),
      remove: () => run({ kind: "discard" }),
      send: (submission: Submission) => run({ kind: "send", submission }),
    },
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
