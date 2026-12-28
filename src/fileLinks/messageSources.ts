import {
  type AssistantMessage,
  type ConversationMessage,
  localCalls,
} from "../agent/messages/conversation";
import { contentToText, toolPartText } from "../runtime/content";
import { messageReasoning } from "../runtime/reasoning";
import { freeformCallInput } from "../runtime/tools/arguments";
import { outputParts } from "../runtime/tools/output";
import { formatToolInput } from "./toolInput";
import type { FileLinkSurface } from "./types";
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
