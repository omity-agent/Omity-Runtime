import {
  type ConversationMessage,
  inputMessageId,
  userMessage,
} from "../domain/conversation/messages";
import type { RunCursor } from "../domain/execution/cursor";
import { agentPlan } from "../domain/execution/hookPlan";
import { acceptsInputs } from "../domain/execution/lifecycle/boundaries";
import { localize } from "../i18n/server";
import type { HostContext } from "./context";

export function acceptInputs(
  ctx: HostContext,
  runId: number,
  version: number,
  cursor: RunCursor,
  messages: ConversationMessage[],
) {
  if (!acceptsInputs(cursor)) {
    return undefined;
  }
  const { sessionId, db } = ctx,
    pending = db.pendingInputs(sessionId);
  if (pending.length === 0) {
    return undefined;
  }
  const sources = pending.map((item) => inputMessageId(sessionId, item.id)),
    next: RunCursor = { kind: "hooks", plan: agentPlan("before", sources) };
  db.consumeInputs(sessionId, pending, { next, runId, version });
  for (const [index, item] of pending.entries()) {
    messages.push(userMessage(item.content, sources[index]));
  }
  ctx.logger.info(localize("runtime:append.inputAddedAtBoundary"), {
    inputIds: pending.map((item) => item.id),
  });
  return next;
}
