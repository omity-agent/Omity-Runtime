import { type ConversationMessage } from "../../domain/conversation/messages";
import { type RunCursor, type Transition } from "../../domain/execution/cursor";
import { StepBoundary } from "../../domain/execution/lifecycle/boundaries";
import type { QueuedInput } from "../../domain/session/control";
import { isRetryableModelError } from "../../failures/modelRetry";
import { advanceHooks } from "../../hooks/transitions";
import { localize } from "../../i18n/server";
import { acceptInputs } from "../appends";
import type { HostContext } from "../context";
import { waitBeforeModelRetry } from "../retry";
import { finishRun } from "../run";
import { initialCursor } from "./actions";
import { performOperation } from "./operations";
import { pauseForStop, waitIfPaused } from "./pause";
export async function executeRun(ctx: HostContext, input: QueuedInput) {
  const { db, sessionId } = ctx,
    inputId = input.id,
    saved = db.readProgress(input.runId),
    step = new StepBoundary(),
    messages = db.history(sessionId);
  if (saved && saved.transcriptRevision < db.transcriptRevision(sessionId)) {
    db.discardStreamSegment(inputId, saved.transcriptRevision);
  }
  let version = saved?.version ?? 0,
    cursor: RunCursor =
      saved?.action ??
      (input.userMessageId === null
        ? { kind: "model" }
        : initialCursor(messages, ctx.settings.toolExecution.parallel)),
    retries = 0;
  for (;;) {
    if (pauseForStop(ctx, input)) {
      return;
    }
    const control = db.control(sessionId),
      stepCompleted = step.reached(control, cursor.kind);
    if (control === "pause" || stepCompleted) {
      if (
        stepCompleted &&
        db.transition(sessionId, { kind: "stepCompleted", runId: input.runId })
      ) {
        ctx.logger.info(localize("runtime:step.completed"), { inputId });
      }
      if (!(await waitIfPaused(ctx, input))) {
        return;
      }
      step.reset();
      continue;
    }
    if (cursor.kind === "done") {
      finishRun(ctx, input, messages, cursor.finalMessageId);
      return;
    }
    const accepted = acceptInputs(ctx, input.runId, version, cursor, messages);
    if (accepted) {
      cursor = accepted;
      version += 1;
      continue;
    }
    const current = cursor;
    let result: Transition;
    if (current.kind === "hooks") {
      result = db.planHooks(sessionId, input.runId, version, (quota) =>
        advanceHooks(current, messages, ctx.agent.hooks, input.runId, quota),
      );
    } else {
      try {
        const completed = await performOperation(ctx, inputId, current, messages);
        if (!completed) {
          step.reset();
          continue;
        }
        result = completed;
        retries = 0;
        step.record(control, current.kind);
      } catch (error) {
        if (current.kind !== "model" || !isRetryableModelError(error)) {
          throw error;
        }
        retries += 1;
        await waitBeforeModelRetry(ctx, input, error, retries);
        continue;
      }
    }
    const progress = { next: result.next, runId: input.runId, version };
    if (result.messages) {
      const delta = applyMessages(messages, result.messages);
      db.syncHistory(sessionId, messages, { ...progress, ...delta });
    } else if (current.kind !== "hooks") {
      db.saveProgress(sessionId, progress);
    }
    version += 1;
    cursor = result.next;
  }
}
function applyMessages(messages: ConversationMessage[], updates: ConversationMessage[]) {
  const replace = updates[0]?.id && updates[0].id === messages.at(-1)?.id,
    position = messages.length - (replace ? 1 : 0),
    previous = messages.splice(position, messages.length - position, ...updates);
  return { position, previous };
}
