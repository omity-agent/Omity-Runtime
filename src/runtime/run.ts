import type { QueuedInput } from "../domain/session/control";
import type { ErrorDetails } from "../failures/details";
import { localize } from "../i18n/server";
import type { HostContext } from "./context";
export function finishRun(ctx: HostContext, input: QueuedInput, content: string) {
  if (!content) {
    throw new Error(localize("runtime:run.finalTextMissing"));
  }
  ctx.db.transition(ctx.sessionId, { kind: "finish", runId: input.runId });
  ctx.observer?.completed?.(ctx.sessionId, input.runId, content);
  ctx.logger.info(localize("runtime:run.completed"), {
    chars: content.length,
    inputId: input.id,
  });
}
export function pauseFailedRun(ctx: HostContext, input: QueuedInput, error: ErrorDetails) {
  ctx.db.transition(ctx.sessionId, { kind: "pause", runId: input.runId, error });
  ctx.observer?.failure?.(ctx.sessionId, error, input.runId);
}
