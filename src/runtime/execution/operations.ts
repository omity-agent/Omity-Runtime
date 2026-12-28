import { invokeToolBatch, pendingToolBatch } from "../../agent/toolBatch";
import { type ConversationMessage } from "../../domain/conversation/messages";
import { type RunCursor, type Transition } from "../../domain/execution/cursor";
import { hookResult } from "../../hooks/transitions";
import type { HostContext } from "../context";
import { createStreamLogState, discardActiveStream } from "../stream";
import { recordHookToolStarted } from "../stream/invocations";
import { recordModelStreamPart, recordToolStarted } from "../stream/model";
import { TextStreamWriter } from "../stream/textWriter";
import { modelResult, toolResults } from "./actions";
type Operation = Extract<RunCursor, { kind: "model" | "hook" | "tools" }>;
export async function performOperation(
  ctx: HostContext,
  inputId: number,
  cursor: Operation,
  messages: ConversationMessage[],
): Promise<Transition | undefined> {
  using execution = ctx.notifications.startOperation(ctx.controller.signal);
  const { signal } = execution,
    after = ctx.db.transcriptRevision(ctx.sessionId);
  try {
    signal.throwIfAborted();
    const result = await invoke(ctx, inputId, cursor, messages, signal, after);
    signal.throwIfAborted();
    return result;
  } catch (error) {
    ctx.db.discardStreamSegment(inputId, after);
    ctx.observer?.changed?.(ctx.sessionId);
    if (!execution.interrupted()) {
      throw error;
    }
    return undefined;
  }
}
async function invoke(
  ctx: HostContext,
  inputId: number,
  cursor: Operation,
  messages: ConversationMessage[],
  signal: AbortSignal,
  after: number,
) {
  const { agent } = ctx;
  if (cursor.kind === "model") {
    const state = createStreamLogState();
    await using writer = new TextStreamWriter(ctx, signal);
    const response = await agent.requestModel(
      messages,
      writer.signal,
      () => state.activity.waiting(ctx),
      async (event) => {
        if (event.replacePrevious) {
          await writer.flush();
          writer.signal.throwIfAborted();
          discardActiveStream(ctx, state, inputId, after);
        }
        await recordModelStreamPart(ctx, inputId, event, state, writer);
      },
    );
    await writer.flush();
    return modelResult(response, ctx.settings.toolExecution.parallel, cursor.outputs);
  }
  ctx.observer?.activity?.(ctx.sessionId, "tool");
  if (cursor.kind === "hook") {
    if (cursor.mode === "takeover") {
      recordHookToolStarted(ctx, inputId, cursor.call);
    }
    const output = await agent.invokeTool(cursor.call, signal);
    return hookResult(cursor, output, messages);
  }
  const batch = pendingToolBatch(messages);
  recordToolStarted(ctx, batch, inputId);
  const outputs = await invokeToolBatch(batch, (call) => agent.invokeTool(call, signal));
  return toolResults(cursor, outputs, agent.hooks.enabled ? messages.length : undefined);
}
