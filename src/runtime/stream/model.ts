import { appendReasoningDelta, flushReasoning } from "../../domain/conversation/reasoning";
import type { ModelStreamEvent } from "../../domain/execution/modelStream";
import type { HostContext } from "../context";
import type { StreamLogState } from "../stream";
import { recordInvocation } from "./invocations";
import { sequentialPart } from "./parts";
import type { TextStreamWriter } from "./textWriter";
type StreamContext = Pick<HostContext, "db" | "observer" | "sessionId">;
export function recordModelStreamPart(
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
    ctx.db.discardProvisionalInputs(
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
    writer.add({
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
    writer.add({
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
    recordInvocation(ctx, inputId, event, state.parts, writer);
  }
}
