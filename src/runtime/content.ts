import type { BaseMessage } from "@langchain/core/messages";
import { isNotNil } from "es-toolkit";

import type { ToolOutputSnapshot } from "../types";

export function toolPartText(part: ToolOutputSnapshot["parts"][number]) {
  return part.type === "text" ? part.text : "\n";
}
function partText(part: unknown, requireTextType: boolean) {
  if (typeof part === "string") {
    return part;
  }
  if (
    typeof part !== "object" ||
    part === null ||
    !("text" in part) ||
    typeof part.text !== "string"
  ) {
    return undefined;
  }
  return !requireTextType || ("type" in part && part.type === "text") ? part.text : undefined;
}
export function contentToText(content: unknown): string {
  return Array.isArray(content)
    ? content.map((part) => partText(part, false)).join("")
    : typeof content === "string"
      ? content
      : "";
}
function modelTextParts(content: unknown): string[] {
  if (typeof content === "string") {
    return [content];
  }
  return Array.isArray(content) ? content.map((part) => partText(part, true)).filter(isNotNil) : [];
}
export function modelText(content: unknown) {
  return modelTextParts(content).join("");
}
export function messageContentParts(message: BaseMessage) {
  const stored = modelTextParts(message.additional_kwargs["aiSdkContent"]);
  return stored.length > 0 ? stored : modelTextParts(message.content);
}
export function messageContentToText(message: BaseMessage) {
  const content = message.additional_kwargs["aiSdkContent"] ?? message.content;
  if (!Array.isArray(content)) {
    return contentToText(content);
  }
  let current = "",
    previous = "";
  for (const part of content) {
    const text = partText(part, true);
    if (text === undefined) {
      previous = current || previous;
      current = "";
    } else {
      current += text;
    }
  }
  return current || previous;
}
