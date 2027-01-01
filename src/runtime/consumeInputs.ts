import type { QueuedInput } from "../domain/session/control";
import { captureError } from "../failures/details";
import { localize } from "../i18n/server";
import type { HostContext } from "./context";
import { executeRun } from "./execution/executeRun";
import { pauseForMcpUnavailable, pauseForStop, waitIfPaused } from "./execution/pause";
import { pauseFailedRun } from "./run";
export async function processInput(ctx: HostContext, item: QueuedInput) {
  const end = ctx.logger.child(localize("runtime:queue.label", { inputId: item.id.toString() }));
  try {
    if (await waitIfPaused(ctx, item)) {
      await executeRun(ctx, item);
    }
  } catch (error) {
    if (ctx.db.runStatus(item.runId) === "done") {
      throw error;
    }
    if (pauseForStop(ctx, item)) {
      return;
    }
    if (pauseForMcpUnavailable(ctx, item, error)) {
      return;
    }
    const details = captureError(error);
    pauseFailedRun(ctx, item, details);
    ctx.logger.error(localize("runtime:queue.pausedAfterFailure"), {
      error: details,
      inputId: item.id,
    });
  } finally {
    end();
  }
}
