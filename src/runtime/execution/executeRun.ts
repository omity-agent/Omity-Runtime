import { type ConversationMessage } from "../../agent/messages/conversation";
import { advanceHooks } from "../../hooks/transitions";
import {
  readProgress,
  saveProgress,
} from "../../infrastructure/database/records/execution/runs/progress";
import { runTransaction } from "../../infrastructure/database/sqlite/connection";
import { acceptInputs } from "../appends";
import type { HostContext } from "../context";
import { waitBeforeModelRetry } from "../retry";
import { type ActiveRun, cancelRun, finishRun } from "../run";
import { isRetryableModelError } from "../transientErrors";
import { initialCursor, type RunCursor, type Transition } from "./actions";
import { performOperation } from "./operations";
import { pauseForStop, waitIfPaused } from "./pause";
import { waitAfterCompletedStep } from "./step";

export async function executeRun(ctx: HostContext, run: ActiveRun) {
  const { db, sessionId } = ctx,
    inputId = run.items[0].id,
    saved = readProgress(db.db, run.id),
    messages = db.history(sessionId);
  if (saved && saved.eventCursor < db.eventCursor()) {
    db.discardStreamSegment(inputId, saved.eventCursor);
  }
  let version = saved?.version ?? 0,
    cursor: RunCursor =
      saved?.action ??
      (run.items[0].userMessageId === null
        ? { kind: "model" }
        : initialCursor(messages, ctx.settings.toolExecution.parallel)),
    retries = 0,
    stepped: "model" | "tools" | undefined;
  for (;;) {
    const control = db.control(sessionId);
    if (control === "cancel") {
      cancelRun(ctx, run);
      return;
    }
    if (pauseForStop(ctx, run)) {
      return;
    }
    if (control === "pause" || control === "pause_cancel") {
      if (!(await waitIfPaused(ctx, run))) {
        return;
      }
      stepped = undefined;
      continue;
    }
    if (control === "running") {
      stepped = undefined;
    }
    if (
      (cursor.kind === "model" || cursor.kind === "tools") &&
      (stepped === "model" || (stepped === "tools" && cursor.kind === "model"))
    ) {
      if (!(await waitAfterCompletedStep(ctx, run))) {
        return;
      }
      stepped = undefined;
      continue;
    }
    if (cursor.kind === "done") {
      finishRun(ctx, run, messages, cursor.finalMessageId);
      return;
    }
    const accepted = acceptInputs(ctx, run, version, cursor, messages);
    if (accepted) {
      cursor = accepted;
      version += 1;
      continue;
    }
    const current = cursor;
    let result: Transition;
    if (current.kind === "hooks") {
      result = runTransaction(db.db, () => {
        const planned = advanceHooks(current, messages, ctx.agent.hooks, run.id);
        if (!planned.messages) {
          saveProgress(db.db, sessionId, { next: planned.next, runId: run.id, version });
        }
        return planned;
      });
    } else {
      try {
        const completed = await performOperation(ctx, inputId, current, messages);
        if (!completed) {
          stepped = undefined;
          continue;
        }
        result = completed;
        retries = 0;
        if (control === "step" && current.kind !== "hook") {
          stepped ??= current.kind;
        }
      } catch (error) {
        if (current.kind !== "model" || !isRetryableModelError(error)) {
          throw error;
        }
        retries += 1;
        await waitBeforeModelRetry(ctx, run, error, retries);
        continue;
      }
      if (!result.messages) {
        saveProgress(db.db, sessionId, { next: result.next, runId: run.id, version });
      }
    }
    if (result.messages) {
      await commitMessages(ctx, run.id, version, messages, result.messages, result.next);
      ctx.observer?.changed?.(sessionId);
    }
    version += 1;
    cursor = result.next;
  }
}

async function commitMessages(
  ctx: HostContext,
  runId: number,
  version: number,
  messages: ConversationMessage[],
  updates: ConversationMessage[],
  next: RunCursor,
) {
  const replace = updates[0]?.id && updates[0].id === messages.at(-1)?.id,
    position = messages.length - (replace ? 1 : 0),
    previous = messages.splice(position, messages.length - position, ...updates);
  await ctx.db.syncHistory(ctx.sessionId, messages, { next, position, previous, runId, version });
}
