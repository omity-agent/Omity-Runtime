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
    cursor: RunCursor = saved?.action ?? { kind: "model" },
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
      finishRun(ctx, input, cursor.reply);
      return;
    }
    const accepted =
      cursor.kind === "model" && db.hasModelResult(input.runId, version)
        ? undefined
        : acceptInputs(ctx, input.runId, version, cursor, messages);
    if (accepted) {
      cursor = accepted;
      version += 1;
      continue;
    }
    const current = cursor;
    let result: Transition;
    if (current.kind === "hooks") {
      result = db.planHooks(sessionId, input.runId, version, (quota) =>
        advanceHooks(current, ctx.agent.hooks, input.runId, quota),
      );
    } else {
      try {
        const completed = await performOperation(
          ctx,
          inputId,
          input.runId,
          version,
          current,
          messages,
        );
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
      db.commitTransition(sessionId, input.runId, version, result);
    }
    if (result.messages) messages.push(...result.messages);
    version += 1;
    cursor = result.next;
  }
}
