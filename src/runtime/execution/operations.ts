import { invokeToolBatch } from "../../agent/toolBatch";
import { type ConversationMessage } from "../../domain/conversation/messages";
import { type RunCursor, type Transition } from "../../domain/execution/cursor";
import { scheduleResponse } from "../../domain/execution/hookPlan";
import type { StepKey } from "../../domain/execution/workflow/steps";
import { hookResult } from "../../hooks/transitions";
import { localize } from "../../i18n/server";
import type { HostContext } from "../context";
import { createStreamLogState, discardActiveStream } from "../stream";
import { recordHookToolStarted, recordToolStarted } from "../stream/invocations";
import { recordModelStreamPart } from "../stream/model";
import { TextStreamWriter } from "../stream/textWriter";
import { modelResult, toolResults } from "./actions";
type Operation = Extract<RunCursor, { kind: "model" | "hook" | "tools" }>;
export async function performOperation(
  ctx: HostContext,
  inputId: number,
  runId: number,
  version: number,
  cursor: Operation,
  messages: ConversationMessage[],
): Promise<Transition | undefined> {
  using execution = ctx.notifications.startOperation(ctx.controller.signal);
  const { signal } = execution,
    after = ctx.db.transcriptRevision(ctx.sessionId);
  try {
    signal.throwIfAborted();
    const result = await invoke(ctx, inputId, cursor, messages, signal, after, {
      runId,
      version,
      sessionId: ctx.sessionId,
    });
    signal.throwIfAborted();
    return result;
  } catch (error) {
    ctx.db.discardStreamSegment(inputId, after);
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
  key: Omit<StepKey, "slot">,
) {
  const { agent, db } = ctx,
    contextSize = messages.length;
  if (cursor.kind === "model") {
    const lease = db.claimStep({ ...key, slot: "model" }, { kind: "model", contextSize });
    if (lease.completed) {
      if (!("response" in lease.completed))
        throw new Error(localize("database:execution.progressConflict"));
      return modelResult(lease.completed, cursor.outputs);
    }
    const state = createStreamLogState();
    using writer = new TextStreamWriter(ctx, signal);
    const response = await agent.requestModel(
      messages,
      writer.signal,
      () => state.activity.waiting(ctx),
      (event) => {
        if (event.replacePrevious) {
          writer.flush();
          discardActiveStream(ctx, state, inputId, after);
        }
        recordModelStreamPart(ctx, inputId, event, state, writer);
      },
    );
    writer.flush();

    signal.throwIfAborted();
    const outcome = scheduleResponse(response, ctx.settings.toolExecution.parallel);
    db.completeStep(lease, outcome, false);
    return modelResult(outcome, cursor.outputs);
  }
  ctx.observer?.activity?.(ctx.sessionId, "tool");
  const visible = cursor.kind === "tools" || cursor.mode === "takeover",
    calls = cursor.kind === "tools" ? cursor.calls : [cursor.call],
    leases = new Map(
      calls.map((call) => [
        call.toolCallId,
        db.claimStep(
          { ...key, slot: call.toolCallId },
          {
            kind: cursor.kind === "tools" ? "tool" : "hook",
            call,
            contextSize,
            hookId: cursor.kind === "hook" ? cursor.hookId : undefined,
          },
        ),
      ]),
    ),
    pending = calls.filter((call) => !leases.get(call.toolCallId)?.completed);
  if (cursor.kind === "tools") recordToolStarted(ctx, inputId, pending);
  else if (visible && pending.length) recordHookToolStarted(ctx, inputId, cursor.call);
  const results = await invokeToolBatch(calls, signal, async (call, parent) => {
    const lease = leases.get(call.toolCallId)!;
    if (lease.completed) {
      if (!("message" in lease.completed))
        throw new Error(localize("database:execution.progressConflict"));
      return lease.completed;
    }
    const output = await agent.invokeTool(call, parent);
    db.completeStep(lease, output, visible);
    return output;
  });
  return cursor.kind === "hook"
    ? hookResult(cursor, results[0]!)
    : toolResults(cursor, results, agent.hooks.enabled);
}
