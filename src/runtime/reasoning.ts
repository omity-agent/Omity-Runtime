import type { BaseMessage } from "@langchain/core/messages";
import { isPlainObject as isRecord } from "es-toolkit";
interface ReasoningPart {
  index?: number;
  text: string;
}
interface ReasoningSummary {
  id?: string;
  parts: ReasoningPart[];
}
export interface ReasoningStreamState {
  breakBeforeNext: boolean;
  hasText: boolean;
  itemId?: string;
  lastCharacter: string;
  partIndex?: number;
  pendingAsterisks: string;
  trailingNewlines: number;
}
export function messageReasoning(message: BaseMessage) {
  const metadata: unknown = message.response_metadata,
    output: unknown = isRecord(metadata) ? metadata["output"] : undefined,
    outputParts = Array.isArray(output)
      ? output.flatMap((item) => readReasoningSummary(item)?.parts ?? [])
      : [];
  if (outputParts.length > 0) {
    return joinReasoningParts(outputParts);
  }
  const summary = readReasoningSummary(message.additional_kwargs["reasoning"]);
  if (summary && summary.parts.length > 0) {
    return joinReasoningParts(summary.parts);
  }
  const aiSdkParts = reasoningParts(message.additional_kwargs["aiSdkContent"], "text");
  if (aiSdkParts.length > 0) {
    return joinReasoningParts(aiSdkParts);
  }
  return joinReasoningParts(reasoningParts(message.contentBlocks, "reasoning"));
}
export function createReasoningStreamState(): ReasoningStreamState {
  return {
    breakBeforeNext: false,
    hasText: false,
    lastCharacter: "",
    pendingAsterisks: "",
    trailingNewlines: 0,
  };
}
export function appendReasoningDelta(id: string, text: string, state: ReasoningStreamState) {
  const changed = id !== state.itemId;
  state.breakBeforeNext ||= changed && state.hasText;
  state.itemId = id;
  if (changed) {
    state.partIndex = undefined;
  }
  return appendReasoningPart({ text }, state);
}
function reasoningParts(content: unknown, field: "text" | "reasoning"): ReasoningPart[] {
  if (!Array.isArray(content)) {
    return [];
  }
  return content.flatMap((part) =>
    isRecord(part) && part["type"] === "reasoning" && typeof part[field] === "string"
      ? [{ text: part[field] }]
      : [],
  );
}
function appendReasoningPart(part: ReasoningPart, state: ReasoningStreamState) {
  const changedPart =
      part.index !== undefined && state.partIndex !== undefined && part.index !== state.partIndex,
    needsBreak = state.hasText && (state.breakBeforeNext || changedPart);
  let output = needsBreak ? flushReasoning(state) : "";
  const prefix = needsBreak
    ? missingNewlines(state.trailingNewlines, leadingNewlines(part.text))
    : "";
  output += prefix;
  updateStreamTail(state, prefix);
  state.breakBeforeNext = false;
  if (part.index !== undefined) {
    state.partIndex = part.index;
  }
  return output + appendReasoningText(part.text, state);
}
function joinReasoningParts(parts: ReasoningPart[]) {
  const state = createReasoningStreamState(),
    text = parts
      .map((part, index) => {
        if (index > 0) {
          state.breakBeforeNext = true;
        }
        return appendReasoningPart(part, state);
      })
      .join("");
  return text + flushReasoning(state);
}
function appendReasoningText(text: string, state: ReasoningStreamState) {
  const combined = state.pendingAsterisks + text,
    pending = /\**$/.exec(combined)?.[0] ?? "",
    complete = combined.slice(0, combined.length - pending.length);
  state.pendingAsterisks = pending;
  const context = state.lastCharacter + complete,
    normalized = context
      .replaceAll(/(?<character>\S)\*{4}(?=\S)/g, "$<character>**\n\n**")
      .slice(state.lastCharacter.length);
  updateStreamTail(state, normalized);
  return normalized;
}
export function flushReasoning(state: ReasoningStreamState) {
  const pending = state.pendingAsterisks;
  state.pendingAsterisks = "";
  updateStreamTail(state, pending);
  return pending;
}
function readReasoningSummary(value: unknown): ReasoningSummary | null {
  if (!isRecord(value) || value["type"] !== "reasoning") {
    return null;
  }
  const { summary } = value;
  return {
    ...(typeof value["id"] === "string" ? { id: value["id"] } : {}),
    parts: Array.isArray(summary)
      ? summary.flatMap((part) => {
          if (!isRecord(part) || typeof part["text"] !== "string") {
            return [];
          }
          return [
            {
              text: part["text"],
              ...(typeof part["index"] === "number" ? { index: part["index"] } : {}),
            },
          ];
        })
      : [],
  };
}
function missingNewlines(trailing: number, leading: number) {
  return "\n".repeat(Math.max(0, 1 - trailing - leading));
}
function leadingNewlines(value: string) {
  return /^\n*/.exec(value)?.[0].length ?? 0;
}
function updatedTrailingNewlines(previous: number, appended: string) {
  const trailing = /\n*$/.exec(appended)?.[0].length ?? 0;
  return trailing === appended.length ? previous + trailing : trailing;
}
function updateStreamTail(state: ReasoningStreamState, appended: string) {
  if (!appended) {
    return;
  }
  state.hasText = true;
  state.lastCharacter = appended.at(-1) ?? state.lastCharacter;
  state.trailingNewlines = updatedTrailingNewlines(state.trailingNewlines, appended);
}
