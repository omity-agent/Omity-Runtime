import type { ModelStreamEvent } from "../../agent/model/request";
import type { pendingToolBatch } from "../../agent/toolBatch";
import { discardProvisionalInputs } from "../../infrastructure/database/records/transcript/toolStreamIdentity";
import type { HostContext } from "../context";
import { appendReasoningDelta, flushReasoning } from "../reasoning";
import type { StreamLogState } from "../stream";
import { freeformCallInput, toolValueText } from "../tools/arguments";
import { recordInvocation, toolStartEvents } from "./invocations";
import { sequentialPart } from "./parts";
import type { TextStreamWriter } from "./textWriter";
type StreamContext = Pick<HostContext, "db" | "observer" | "sessionId" | "settings">;
export async function recordModelStreamPart(
  ctx: StreamContext,
  inputId: number,
  event: ModelStreamEvent,
  state: StreamLogState,
  writer: TextStreamWriter,
) {
  const { part } = event;
  state.activity.receive(ctx, part);
  if (part.type === "finish") {
    const { messageId, tools } = state.parts;
    discardProvisionalInputs(
      ctx.db.db,
      ctx.sessionId,
      messageId,
      [...tools.values()].filter((tool) => tool.phase !== "confirmed").map((tool) => tool.partId),
    );
    return;
  }
  if (part.type === "reasoning-end") {
    const value = flushReasoning(state.parts.reasoning);
    if (!value) {
      return;
    }
    const { messageId } = state.parts;
    await writer.add({
      inputId,
      kind: "assistant_reasoning_delta",
      messageId,
      partId: sequentialPart(state.parts, "assistant_reasoning_delta"),
      value,
    });
    return;
  }
  if (part.type === "text-delta" || part.type === "reasoning-delta") {
    const kind = part.type === "text-delta" ? "assistant_text_delta" : "assistant_reasoning_delta",
      { messageId } = state.parts,
      value =
        part.type === "reasoning-delta"
          ? appendReasoningDelta(part.id, part.text, state.parts.reasoning)
          : part.text;
    await writer.add({
      inputId,
      kind,
      messageId,
      partId: sequentialPart(state.parts, kind),
      value,
    });
    if (part.type === "text-delta") {
      ctx.observer?.token?.(ctx.sessionId, inputId, part.text);
    }
  } else {
    await recordInvocation(ctx, inputId, event, state.parts, writer);
  }
}
export function recordToolStarted(
  ctx: StreamContext,
  calls: ReturnType<typeof pendingToolBatch>,
  inputId: number,
) {
  const events = calls.flatMap((call) => {
    if (ctx.db.toolCancellation(ctx.sessionId, call.toolCallId) !== undefined) {
      return [];
    }
    return toolStartEvents(ctx, inputId, call.toolCallId, call.toolName, () => {
      const raw = freeformCallInput(call);
      return { argumentsText: raw ?? toolValueText(call.input), freeform: raw !== undefined };
    });
  });
  ctx.db.appendPlainStreams(ctx.sessionId, events);
}
