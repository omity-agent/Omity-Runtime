import { type ToolCall } from "../../domain/conversation/messages";
import type { ModelStreamEvent } from "../../domain/execution/modelStream";
import type { StreamEventDraft } from "../../domain/execution/streamEvent";
import { displayToolInput, freeformCallInput, toolValueText } from "../../domain/tools/arguments";
import { providerOutputSnapshot } from "../../domain/tools/snapshots";
import { captureError } from "../../failures/details";
import { localize } from "../../i18n/server";
import type { HostContext } from "../context";
import type { StreamLogState } from "../stream";
import { toolPart } from "./parts";
import type { TextStreamWriter } from "./textWriter";
type InvocationContext = Pick<HostContext, "db" | "sessionId">;
interface ToolIdentity {
  messageId: string;
  partId: string;
}
export function recordHookToolStarted(ctx: InvocationContext, inputId: number, call: ToolCall) {
  ctx.db.appendStreams(ctx.sessionId, toolStartEvents(ctx, inputId, call));
}
export function recordToolStarted(
  ctx: InvocationContext,
  inputId: number,
  calls: readonly ToolCall[],
) {
  const events = calls.flatMap((call) =>
    ctx.db.toolCancellation(ctx.sessionId, call.toolCallId) === undefined
      ? toolStartEvents(ctx, inputId, call)
      : [],
  );
  ctx.db.appendStreams(ctx.sessionId, events);
}
function toolStartEvents(ctx: InvocationContext, inputId: number, call: ToolCall) {
  const { toolCallId: callId, toolName } = call,
    existing = ctx.db.findToolStreamIdentity(ctx.sessionId, callId),
    identity = existing ?? { messageId: callId, partId: callId },
    events: StreamEventDraft[] = [];
  if (!existing) {
    const raw = freeformCallInput(call);
    events.push({
      ...identity,
      inputId,
      kind: "tool_call_delta",
      value: {
        argumentsText: raw ?? toolValueText(call.input),
        ...(raw === undefined ? {} : { freeform: true }),
        idDelta: callId,
        index: 0,
        inputComplete: true,
        nameDelta: toolName,
      },
    });
  }
  events.push(toolStartedEvent(inputId, callId, identity));
  return events;
}
function toolStartedEvent(
  inputId: number,
  callId: string,
  { messageId, partId }: ToolIdentity,
): Extract<StreamEventDraft, { kind: "tool_started" }> {
  return {
    inputId,
    kind: "tool_started",
    messageId,
    partId,
    value: callId,
  };
}
export function recordInvocation(
  ctx: InvocationContext,
  inputId: number,
  event: ModelStreamEvent,
  parts: StreamLogState["parts"],
  writer: TextStreamWriter,
) {
  const { part } = event;
  if (
    part.type !== "tool-input-start" &&
    part.type !== "tool-input-delta" &&
    part.type !== "tool-input-end" &&
    part.type !== "tool-call" &&
    part.type !== "tool-result" &&
    part.type !== "tool-error"
  ) {
    return;
  }
  writer.flush();
  const { messageId } = parts;
  if (part.type === "tool-input-end" || (part.type === "tool-call" && part.invalid)) {
    const stream = parts.tools.get(part.type === "tool-input-end" ? part.id : part.toolCallId);
    if (!stream || stream.inputComplete) return;
    stream.inputComplete = true;
    ctx.db.appendStream(ctx.sessionId, {
      inputId,
      kind: "tool_call_delta",
      messageId,
      partId: stream.partId,
      value: { index: stream.index, inputComplete: true },
    });
    return;
  }
  if (part.type === "tool-input-start" || part.type === "tool-input-delta") {
    const stream = toolPart(parts, part.id),
      { index, partId } = stream;
    if (part.type === "tool-input-start") {
      stream.phase = "identified";
    }
    ctx.db.appendStream(ctx.sessionId, {
      inputId,
      kind: "tool_call_delta",
      messageId,
      partId,
      value:
        part.type === "tool-input-delta"
          ? { argumentsDelta: part.delta, index }
          : {
              ...(event.freeform ? { freeform: true } : {}),
              idDelta: part.id,
              index,
              nameDelta: part.toolName,
              ...(part.providerExecuted ? { providerExecuted: true } : {}),
            },
    });
    return;
  }
  const { toolCallId: callId } = part;
  if (part.type === "tool-call") {
    const stream = toolPart(parts, callId),
      { index, partId, inputComplete } = stream,
      anonymous = stream.phase === "anonymous";
    stream.phase = "confirmed";
    stream.inputComplete = true;
    if (!anonymous && inputComplete && !part.providerExecuted) {
      return;
    }
    const events: StreamEventDraft[] = [
      {
        inputId,
        kind: "tool_call_delta",
        messageId,
        partId,
        value: {
          argumentsText: toolValueText(
            part.providerExecuted ? displayToolInput(part.input) : part.input,
          ),
          index,
          inputComplete: true,
          ...(anonymous ? { idDelta: callId, nameDelta: part.toolName } : {}),
          ...(!part.providerExecuted && typeof part.input === "string" ? { freeform: true } : {}),
          ...(part.providerExecuted ? { providerExecuted: true } : {}),
        },
      },
    ];
    if (part.providerExecuted) {
      events.push(toolStartedEvent(inputId, callId, { messageId, partId }));
    }
    ctx.db.appendStreams(ctx.sessionId, events);
    return;
  }
  if (!part.providerExecuted || (part.type === "tool-result" && part.preliminary)) {
    return;
  }
  const identity = parts.tools.has(callId)
    ? { messageId, partId: toolPart(parts, callId).partId }
    : ctx.db.findToolStreamIdentity(ctx.sessionId, callId);
  if (!identity) {
    throw new Error(localize("runtime:stream.toolResultCallMissing", { callId }));
  }
  const output: unknown =
    part.type === "tool-error" ? captureError(part.error) : (part.output ?? null);
  ctx.db.appendStream(ctx.sessionId, {
    inputId,
    kind: "tool_finished",
    messageId: identity.messageId,
    partId: identity.partId,
    value: { callId, output: providerOutputSnapshot(output) },
  });
}
