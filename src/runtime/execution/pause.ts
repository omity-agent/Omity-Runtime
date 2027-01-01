import type { QueuedInput } from "../../domain/session/control";
import { captureError, type ErrorDetails } from "../../failures/details";
import { findMcpStdioUnavailable } from "../../failures/mcpAvailability";
import { localize } from "../../i18n/server";
import { type HostContext, waitForWake } from "../context";

export function pauseForStop(ctx: HostContext, input: QueuedInput) {
  if (!ctx.stopping?.aborted && !ctx.controller.signal.aborted) {
    return false;
  }
  ctx.db.transition(ctx.sessionId, { kind: "pause", runId: input.runId });
  return true;
}
export function pauseForMcpUnavailable(ctx: HostContext, input: QueuedInput, error: unknown) {
  const unavailable = findMcpStdioUnavailable(error);
  if (!unavailable) {
    return false;
  }
  const details = captureError(unavailable);
  pauseFailedRun(ctx, input, details);
  ctx.logger.warn(localize("runtime:pause.mcpUnavailable"), {
    inputId: input.id,
    server: unavailable.serverName,
  });
  return true;
}
export async function waitIfPaused(ctx: HostContext, input: QueuedInput) {
  let pauseLogged = false;
  for (;;) {
    if (pauseForStop(ctx, input)) {
      return false;
    }
    const checkpoint = ctx.notifications.checkpoint(),
      control = ctx.db.control(ctx.sessionId);
    if (control !== "pause") {
      ctx.db.transition(ctx.sessionId, { kind: "begin", runId: input.runId });
      ctx.observer?.activity?.(ctx.sessionId, "waiting");
      return true;
    }
    if (!pauseLogged) {
      ctx.db.transition(ctx.sessionId, { kind: "pause", runId: input.runId });
      ctx.logger.info(localize("runtime:pause.waitingForResume"), {
        inputId: input.id,
      });
      pauseLogged = true;
    }
    await waitForWake(ctx, checkpoint);
  }
}
export function pauseFailedRun(ctx: HostContext, input: QueuedInput, error: ErrorDetails) {
  ctx.db.transition(ctx.sessionId, { kind: "pause", runId: input.runId, error });
  ctx.observer?.failure?.(ctx.sessionId, error, input.runId);
}
