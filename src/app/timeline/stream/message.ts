import { parsePartial } from "json-so-far";

import type { FileLinkSet } from "../../../fileLinks/types";
import { countTokens } from "../../../runtime/tokenizer";
import { localize } from "../../frontend/i18n";
import { linksFor } from "../build/fileLinks";
import { allContent, lastContentGroup } from "../contentSelection";
import type {
  DisplayEvent,
  DisplayToolCall,
  ReasoningTranslation,
  TimelineMessage,
  TimelinePart,
} from "../contracts/projection";
import { streamCallKey } from "../tool/correlation";
import { type ToolStates, toolTimelinePart } from "../tool/lifecycle";
import { beginToolPart, extendToolPart, type ToolPart } from "./callAssembly";
type StreamPart = TextPart | ToolPart;
type TextPart = {
  [Kind in "assistant_reasoning_delta" | "assistant_text_delta"]: {
    content: string;
    kind: Kind;
    offset: number;
  };
}["assistant_reasoning_delta" | "assistant_text_delta"];
export interface StreamMessage {
  contentLength: number;
  firstEventId: number;
  messageId: string;
  parts: Map<string, StreamPart>;
  reasoningLength: number;
}
export function createStreamPart(
  event: Exclude<DisplayEvent, { kind: "tool_finished" | "tool_started" | "user_appended" }>,
  message: StreamMessage,
): StreamPart {
  if (event.kind === "tool_call_delta") {
    return beginToolPart(event.value);
  }
  const offset =
    event.kind === "assistant_text_delta" ? message.contentLength : message.reasoningLength;
  updateLength(message, event.kind, event.value.length);
  return { content: event.value, kind: event.kind, offset };
}
export function mergeStreamPart(
  part: StreamPart,
  event: Exclude<DisplayEvent, { kind: "tool_finished" | "tool_started" | "user_appended" }>,
  message: StreamMessage,
) {
  if (part.kind !== event.kind) {
    throw new Error(
      localize("diagnostics:transcript.streamPartTypeChanged", { partId: event.partId }),
    );
  }
  if (part.kind === "tool_call_delta" && event.kind === "tool_call_delta") {
    extendToolPart(part, event.value);
  } else if (part.kind !== "tool_call_delta" && event.kind !== "tool_call_delta") {
    part.content += event.value;
    updateLength(message, event.kind, event.value.length);
  }
}
export function projectStreamMessage(
  message: StreamMessage,
  lifecycle: ToolStates,
  fileLinks: FileLinkSet[],
  reasoningTranslations: ReasoningTranslation[],
): TimelineMessage {
  const parts = [...message.parts].flatMap(([partId, part]): TimelinePart[] => {
      if (part.kind === "tool_call_delta") {
        const key = streamCallKey(message.messageId, partId),
          call = displayCall(part, message.messageId, key);
        return [toolTimelinePart(call, key, "streaming", lifecycle, fileLinks)];
      }
      return textTimelinePart(
        part,
        message.messageId,
        part.kind === "assistant_text_delta" ? "content" : "reasoning",
        fileLinks,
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
  fileLinks: FileLinkSet[],
  reasoningTranslations: ReasoningTranslation[],
): TimelinePart[] {
  if (!part.content.trim()) {
    return [];
  }
  const links = linksFor(fileLinks, ownerId, surface, part);
  return surface === "reasoning"
    ? [
        {
          content: part.content,
          messageId: ownerId,
          ...links,
          streaming: true,
          translations: reasoningTranslations.filter(
            (translation) => translation.source === part.content,
          ),
          type: surface,
        },
      ]
    : [{ content: part.content, ...links, type: surface }];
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
function updateLength(
  message: StreamMessage,
  kind: "assistant_reasoning_delta" | "assistant_text_delta",
  length: number,
) {
  if (kind === "assistant_text_delta") {
    message.contentLength += length;
  } else {
    message.reasoningLength += length;
  }
}
