import { runWorkflow } from "../../domain/execution/workflow/engine";
import type { QueuedInput } from "../../domain/session/control";
import { localize } from "../../i18n/server";
import type { HostContext } from "../context";
import { waitBeforeModelRetry } from "../retry";
import { performOperation } from "./operations";
import { pauseForStop, waitIfPaused } from "./pause";

export async function executeRun(ctx: HostContext, input: QueuedInput) {
  const { db, sessionId, logger } = ctx,
    inputId = input.id,
    reply = await runWorkflow(db, sessionId, input, {
      hooks: ctx.agent.hooks,
      parallel: ctx.settings.toolExecution.parallel,
      stopping: () => pauseForStop(ctx, input),
      resume: () => waitIfPaused(ctx, input),
      stepCompleted: () => logger.info(localize("runtime:step.completed"), { inputId }),
      accepted: (inputIds) =>
        logger.info(localize("runtime:append.inputAddedAtBoundary"), { inputIds }),
      perform: (operation) => performOperation(ctx, inputId, operation),
      retry: (error, attempt) => waitBeforeModelRetry(ctx, input, error, attempt),
    });
  if (reply === undefined) return;
  ctx.observer?.completed?.(sessionId, input.runId, reply);
  logger.info(localize("runtime:run.completed"), { chars: reply.length, inputId });
}
