import { parsePartial } from "json-so-far";

import { countTokens } from "../../../../domain/conversation/tokenizer";
import { localize } from "../../i18n";
import { allContent, lastContentGroup } from "../contentSelection";
import type {
  DisplayEvent,
  DisplayToolCall,
  ReasoningTranslation,
  TimelineMessage,
  TimelinePart,
} from "../projection";
import { type ToolStates, toolTimelinePart } from "../tool/lifecycle";
import { beginToolPart, extendToolPart, streamCallKey, type ToolPart } from "./callAssembly";
type StreamPart = TextPart | ToolPart;
interface TextPart {
  content: string;
  kind: "assistant_reasoning_delta" | "assistant_text_delta";
}
type PartEvent = Exclude<
  DisplayEvent,
  { kind: "tool_finished" | "tool_started" | "user_appended" }
>;
export interface StreamMessage {
  firstEventId: number;
  messageId: string;
  parts: Map<string, StreamPart>;
}
export function createStreamPart(event: PartEvent): StreamPart {
  if (event.kind === "tool_call_delta") {
    return beginToolPart(event.value);
  }
  return { content: event.value, kind: event.kind };
}
export function mergeStreamPart(part: StreamPart, event: PartEvent) {
  if (part.kind !== event.kind) {
    throw new Error(
      localize("diagnostics:transcript.streamPartTypeChanged", { partId: event.partId }),
    );
  }
  if (part.kind === "tool_call_delta" && event.kind === "tool_call_delta") {
    extendToolPart(part, event.value);
  } else if (part.kind !== "tool_call_delta" && event.kind !== "tool_call_delta") {
    part.content += event.value;
  }
}
export function projectStreamMessage(
  message: StreamMessage,
  lifecycle: ToolStates,
  reasoningTranslations: ReasoningTranslation[],
): TimelineMessage {
  const parts = [...message.parts].flatMap(([partId, part]): TimelinePart[] => {
      if (part.kind === "tool_call_delta") {
        const key = streamCallKey(message.messageId, partId),
          call = displayCall(part, message.messageId, key);
        return [toolTimelinePart(call, key, "streaming", lifecycle)];
      }
      return textTimelinePart(
        part,
        message.messageId,
        part.kind === "assistant_text_delta" ? "content" : "reasoning",
        reasoningTranslations,
      );
    }),
    content = allContent(parts),
    copyContent = lastContentGroup(parts);
  return {
    content,
    ...(copyContent === content ? {} : { copyContent }),
    createdAt: 0,
    id: -1,
    key: `stream-${message.messageId}-${message.firstEventId.toString()}`,
    parts,
    role: "assistant",
  };
}
function textTimelinePart(
  part: TextPart,
  ownerId: string,
  surface: "content" | "reasoning",
  reasoningTranslations: ReasoningTranslation[],
): TimelinePart[] {
  if (!part.content.trim()) {
    return [];
  }
  return surface === "reasoning"
    ? [
        {
          content: part.content,
          messageId: ownerId,
          streaming: true,
          translations: reasoningTranslations.filter(
            (translation) => translation.source === part.content,
          ),
          type: surface,
        },
      ]
    : [{ content: part.content, streaming: true, type: surface }];
}
function displayCall(part: ToolPart, messageId: string, key: string): DisplayToolCall {
  const inputText = part.args;
  return {
    id: part.id ?? key,
    index: part.index,
    input: part.freeform ? undefined : parsePartial(inputText, { partialNumbers: true }),
    inputText,
    inputTokens: countTokens(inputText),
    messageId,
    name: part.name || "tool",
    ...(part.providerExecuted ? { providerExecuted: true } : {}),
    ...(part.formal ? {} : { temporary: true }),
    ...(part.freeform ? { rawInput: inputText } : {}),
  };
}
