import type { AssistantMessage, ConversationEntry } from "./messages";
import type { ToolOutputSnapshot } from "./toolContent";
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
  return lastTextGroup(message.content, (part) => (part.type === "text" ? part.text : undefined));
}
export function lastTextGroup<T>(parts: readonly T[], textOf: (part: T) => string | undefined) {
  let text = "";
  for (let index = parts.length - 1; index >= 0; index -= 1) {
    const part = textOf(parts[index]!);
    if (part !== undefined) {
      text = part + text;
    } else if (text) {
      break;
    }
  }
  return text;
}
