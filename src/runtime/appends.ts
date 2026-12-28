import { type ConversationMessage, userMessage } from "../agent/messages/conversation";
import { agentPlan } from "../hooks/plan";
import { localize } from "../i18n/server";
import { inputMessageId } from "../infrastructure/database/records/transcript/messages/history";
import type { HostContext } from "./context";
import type { RunCursor } from "./execution/actions";
import type { ActiveRun } from "./run";

export function acceptInputs(
  ctx: HostContext,
  run: ActiveRun,
  version: number,
  cursor: RunCursor,
  messages: ConversationMessage[],
) {
  if (
    cursor.kind !== "model" &&
    !(cursor.kind === "hooks" && cursor.plan.kind === "agent" && cursor.plan.when === "after")
  ) {
    return undefined;
  }
  const { sessionId, db } = ctx,
    pending = db.pendingInputs(sessionId);
  if (pending.length === 0) {
    return undefined;
  }
  const sources = pending.map((item) => inputMessageId(sessionId, item.id)),
    next: RunCursor = { kind: "hooks", plan: agentPlan("before", sources) },
    ids = db.consumeInputs(sessionId, pending, { next, runId: run.id, version });
  for (const [index, item] of pending.entries()) {
    messages.push(userMessage(item.content, sources[index]));
    const consumed = { ...item, status: "running" as const, userMessageId: ids[index]! };
    if (item.id === run.items[0].id) {
      run.items[0] = consumed;
    } else {
      run.items.push(consumed);
    }
  }
  ctx.logger.info(localize("runtime:append.inputAddedAtBoundary"), {
    inputIds: pending.map((item) => item.id),
  });
  return next;
}
