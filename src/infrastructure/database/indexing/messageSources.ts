import { contentToText, toolPartText } from "../../../domain/conversation/content";
import {
  type AssistantMessage,
  type ConversationMessage,
  localCalls,
} from "../../../domain/conversation/messages";
import { messageReasoning } from "../../../domain/conversation/reasoning";
import { outputParts } from "../../../domain/conversation/toolContent";
import { freeformCallInput } from "../../../domain/tools/arguments";
import { formatToolInput } from "../../../fileLinks/toolInput";
import type { FileLinkSurface } from "../../../fileLinks/types";
interface FileLinkSource {
  ownerId: string;
  surface: FileLinkSurface;
  text: string;
}
export function messageFileLinkSources(messages: ConversationMessage[]) {
  return messages.flatMap(messageSources);
}
function messageSources(message: ConversationMessage): FileLinkSource[] {
  if (message?.role === "tool") {
    return [
      {
        ownerId: message.toolCallId,
        surface: "tool_output",
        text: outputParts(message.content).map(toolPartText).join(""),
      },
    ];
  }
  const content = contentToText(message.content);
  return [
    ...(content ? [{ ownerId: message.id, surface: "content", text: content } as const] : []),
    ...(message?.role === "assistant" ? assistantSources(message) : []),
  ];
}
function assistantSources(message: AssistantMessage): FileLinkSource[] {
  const ownerId = message.id,
    reasoning = messageReasoning(message);
  return [
    ...(reasoning ? [{ ownerId, surface: "reasoning", text: reasoning } as const] : []),
    ...localCalls(message).map((call): FileLinkSource => ({
      ownerId: call.toolCallId,
      surface: "tool_input",
      text: formatToolInput({ input: call.input, rawInput: freeformCallInput(call) }),
    })),
  ];
}
