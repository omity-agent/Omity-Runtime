import type { ModelRetryWarning } from "../domain/execution/retryWarning";
import { captureError } from "../failures/details";
import { localize } from "../i18n/server";
import { type HostContext, waitForWake } from "./context";
import type { ActiveRun } from "./run";
export async function waitBeforeModelRetry(
  ctx: HostContext,
  run: ActiveRun,
  error: unknown,
  attempt: number,
) {
  ctx.observer?.activity?.(ctx.sessionId, "waiting");
  const delayMs = ctx.settings.model.retryDelayMs,
    warning: ModelRetryWarning = {
      code: "model_api_unavailable",
      details: {
        attempt,
        delayMs,
        error: captureError(error),
        inputId: run.items[0].id,
        sessionId: ctx.sessionId,
      },
      message: localize("runtime:retry.modelUnavailable"),
    };
  ctx.observer?.warning?.(ctx.sessionId, warning);
  const deadline = AbortSignal.timeout(delayMs);
  while (!deadline.aborted && !ctx.controller.signal.aborted && !ctx.stopping?.aborted) {
    const checkpoint = ctx.notifications.checkpoint(),
      control = ctx.db.control(ctx.sessionId);
    if (control !== "running" && control !== "step") {
      return;
    }
    await waitForWake(ctx, checkpoint, deadline);
  }
}
