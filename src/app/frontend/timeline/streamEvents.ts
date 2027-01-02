import { parsePartial } from "json-so-far";

import { countTokens } from "../../../domain/conversation/tokenizer";
import type { RunStatus } from "../../../domain/session/control";
import { localize } from "../i18n";
import { allContent, lastContentGroup } from "./contentSelection";
import type { DisplayEvent, DisplayToolCall, TimelineMessage, TimelinePart } from "./projection";
import type { ToolCallIndex } from "./tool/correlation";
import { type ToolStates, toolTimelinePart } from "./tool/lifecycle";

type CallEvent = Extract<DisplayEvent, { kind: "tool_call_delta" }>;
const parsedCalls = new WeakMap<CallEvent, DisplayToolCall>();
function callKey({ messageId, partId }: DisplayEvent) {
  return `stream:${messageId}:${partId}`;
}
function readCall(event: CallEvent): DisplayToolCall {
  const { messageId, value } = event,
    inputText = value.argumentsText ?? value.argumentsDelta ?? "";
  return {
    id: value.idDelta || callKey(event),
    index: value.index,
    input: value.freeform ? undefined : parsePartial(inputText, { partialNumbers: true }),
    inputText,
    inputTokens: countTokens(inputText),
    messageId,
    name: value.nameDelta || "tool",
    ...(value.providerExecuted ? { providerExecuted: true } : {}),
    temporary: true,
    ...(value.freeform ? { rawInput: inputText } : {}),
  };
}

function startedCalls(events: DisplayEvent[]) {
  const starts = new Map<string, string>(),
    owners = new Map<string, string>();
  for (const event of events) {
    if (event.kind !== "tool_started") continue;
    const key = callKey(event),
      id = event.value,
      owner = owners.get(id);
    if (owner && owner !== key)
      throw new Error(
        localize("diagnostics:transcript.formalCallMultipleStreamParts", { callId: id }),
      );
    const prior = starts.get(key);
    if (prior && prior !== id)
      throw new Error(
        localize("diagnostics:transcript.toolStreamCallIdMismatch", {
          previousCallId: prior,
          receivedCallId: id,
        }),
      );
    starts.set(key, id);
    owners.set(id, key);
  }
  return starts;
}
export function streamTimelineMessages(
  events: DisplayEvent[],
  lifecycle: ToolStates,
  persisted: ToolCallIndex,
  inputs: ReadonlyMap<number, RunStatus>,
) {
  const messages = new Map<string, TimelineMessage>(),
    starts = startedCalls(events);
  for (const event of events) {
    if (
      event.kind === "tool_started" ||
      event.kind === "tool_finished" ||
      event.kind === "user_appended"
    )
      continue;
    const { messageId } = event,
      message = messages.getOrInsertComputed(messageId, (): TimelineMessage => ({
        key: `stream-${messageId}-${event.id.toString()}`,
        parts: [],
        role: "assistant",
        id: -1,
        createdAt: 0,
        content: "",
      }));
    if (event.kind === "tool_call_delta") {
      const key = callKey(event),
        formal = starts.get(key),
        draft = parsedCalls.getOrInsertComputed(event, readCall);
      if (formal && event.value.idDelta && !formal.startsWith(event.value.idDelta)) {
        throw new Error(
          localize("diagnostics:transcript.toolStreamCallIdMismatch", {
            previousCallId: event.value.idDelta,
            receivedCallId: formal,
          }),
        );
      }
      starts.delete(key);
      const call: DisplayToolCall = formal ? { ...draft, id: formal, temporary: undefined } : draft;
      if (persisted.has(call)) continue;
      const initial = event.value.inputComplete
        ? "pending"
        : inputs.get(event.inputId) === "running"
          ? "streaming"
          : "interrupted";
      message.parts.push(toolTimelinePart(call, key, initial, lifecycle));
    } else if (event.value.trim()) {
      const part: TimelinePart =
        event.kind === "assistant_text_delta"
          ? { type: "content", content: event.value, streaming: true }
          : { type: "reasoning", content: event.value, messageId, streaming: true };
      message.parts.push(part);
    }
  }
  for (const streamId of starts.keys()) {
    throw new Error(
      localize("diagnostics:transcript.toolStartStreamIdentityMissing", { streamId }),
    );
  }
  const visible: TimelineMessage[] = [];
  for (const message of messages.values()) {
    if (!message.parts.length) continue;
    message.content = allContent(message.parts);
    const copy = lastContentGroup(message.parts);
    if (copy !== message.content) message.copyContent = copy;
    visible.push(message);
  }
  return visible;
}
