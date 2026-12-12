import { z } from "zod";

import type { ModelStreamEvent } from "../../agent/model/request";
import { captureError } from "../../failures/details";
import { localize } from "../../i18n/server";
import { findToolStreamIdentity } from "../../infrastructure/database/records/transcript/toolStreamIdentity";
import type { PlainStreamEventDraft } from "../../infrastructure/database/schema/streamEvent";
import type { HostContext } from "../context";
import type { StreamLogState } from "../stream";
import { displayToolInput, toolValueText } from "../tools/arguments";
import { textOutputSnapshot, toolOutputText } from "../tools/snapshots";
import { toolPart } from "./parts";
import type { TextStreamWriter } from "./textWriter";
type InvocationContext = Pick<HostContext, "db" | "sessionId">;
interface ToolIdentity {
  messageId: string;
  partId: string;
}
export const hookInvocationSchema = z.object({
  argumentsText: z.string(),
  callId: z.string().min(1),
  freeform: z.boolean(),
  kind: z.literal("hook_tool_started"),
  name: z.string().min(1),
});
export type HookInvocation = z.infer<typeof hookInvocationSchema>;
export function recordHookToolStarted(
  ctx: InvocationContext,
  inputId: number,
  { argumentsText, callId, freeform, name }: HookInvocation,
) {
  const existing = findToolStreamIdentity(ctx.db.db, ctx.sessionId, callId),
    identity = existing ?? { messageId: callId, partId: callId },
    events: PlainStreamEventDraft[] = [];
  if (!existing) {
    events.push({
      ...identity,
      inputId,
      kind: "tool_call_delta",
      value: {
        argumentsText,
        ...(freeform ? { freeform: true } : {}),
        idDelta: callId,
        index: 0,
        nameDelta: name,
      },
    });
  }
  events.push(toolStartedEvent(inputId, callId, identity));
  ctx.db.appendPlainStreams(ctx.sessionId, events);
}
export function toolStartedEvent(
  inputId: number,
  callId: string,
  { messageId, partId }: ToolIdentity,
): Extract<PlainStreamEventDraft, { kind: "tool_started" }> {
  return {
    inputId,
    kind: "tool_started",
    messageId,
    partId,
    value: callId,
  };
}
export async function recordInvocation(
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
    (part.type !== "tool-call" || part.invalid) &&
    part.type !== "tool-result" &&
    part.type !== "tool-error"
  ) {
    return;
  }
  await writer.flush();
  if (writer.signal.aborted) {
    return;
  }
  const { messageId } = parts;
  if (part.type === "tool-input-start" || part.type === "tool-input-delta") {
    const { index, partId } = toolPart(parts, part.id);
    await ctx.db.appendStream(ctx.sessionId, {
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
  if (!part.providerExecuted) {
    return;
  }
  const { toolCallId: callId } = part;
  if (part.type === "tool-call") {
    const { index, partId } = toolPart(parts, callId);
    ctx.db.appendPlainStreams(ctx.sessionId, [
      {
        inputId,
        kind: "tool_call_delta",
        messageId,
        partId,
        value: {
          argumentsText: toolValueText(displayToolInput(part.input)),
          index,
          providerExecuted: true,
        },
      },
      toolStartedEvent(inputId, callId, { messageId, partId }),
    ]);
    return;
  }
  if (part.type === "tool-result" && part.preliminary) {
    return;
  }
  const identity = parts.tools.has(callId)
    ? { messageId, partId: toolPart(parts, callId).partId }
    : findToolStreamIdentity(ctx.db.db, ctx.sessionId, callId);
  if (!identity) {
    throw new Error(localize("runtime:stream.toolResultCallMissing", { callId }));
  }
  const output: unknown =
    part.type === "tool-error" ? captureError(part.error) : (part.output ?? null);
  await ctx.db.appendStream(ctx.sessionId, {
    inputId,
    kind: "tool_finished",
    messageId: identity.messageId,
    partId: identity.partId,
    value: { callId, output: textOutputSnapshot(toolOutputText(output)) },
  });
}
