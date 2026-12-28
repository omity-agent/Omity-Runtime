import type { AssistantMessage, ConversationEntry } from "../agent/messages/conversation";
import type { ToolOutputSnapshot } from "./tools/output";
export function toolPartText(part: ToolOutputSnapshot["parts"][number]) {
  return part.type === "text" ? part.text : "\n";
}
export function contentToText(content: ConversationEntry["content"]) {
  return typeof content === "string"
    ? content
    : content.map((part) => (part.type === "text" ? part.text : "")).join("");
}
export function messageContentParts(message: AssistantMessage) {
  return message.content.flatMap((part) => (part.type === "text" ? [part.text] : []));
}
export function messageContentToText(message: ConversationEntry) {
  if (message.role !== "assistant") {
    return contentToText(message.content);
  }
  let current = "",
    previous = "";
  for (const part of message.content) {
    if (part.type === "text") {
      current += part.text;
    } else {
      previous = current || previous;
      current = "";
    }
  }
  return current || previous;
}
