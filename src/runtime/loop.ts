import { localize } from "../i18n/server";
import { processInput } from "./consumeInputs";
import { type HostContext, waitForWake } from "./context";
export async function hostLoop(ctx: HostContext) {
  while (!ctx.controller.signal.aborted) {
    const checkpoint = ctx.notifications.checkpoint(),
      item = ctx.db.nextInput(ctx.sessionId),
      stopping = ctx.stopping?.aborted;
    if (item) {
      await processInput(ctx, item);
    } else if (!stopping) {
      ctx.observer?.activity?.(ctx.sessionId, "idle");
      if (!ctx.db.reclaimStorageIfPending()) {
        ctx.logger.debug(localize("runtime:loop.storageReclaimDelayed"));
      }
      await waitForWake(ctx, checkpoint);
    }
    if (stopping) {
      return;
    }
  }
}
