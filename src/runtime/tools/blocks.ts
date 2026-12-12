import type { ContentBlock, MessageContent } from "@langchain/core/messages";
import { isPlainObject as isRecord } from "es-toolkit";

export function isTextBlock(
  value: unknown,
): value is ContentBlock & { text: string; type: "input_text" | "text" } {
  return (
    isRecord(value) &&
    (value["type"] === "text" || value["type"] === "input_text") &&
    typeof value["text"] === "string"
  );
}
export function isContentBlockArray(value: unknown): value is ContentBlock[] {
  return Array.isArray(value) && value.every(isContentBlock);
}
function isContentBlock(value: unknown): value is ContentBlock {
  return isRecord(value) && typeof value["type"] === "string";
}
export function normalizeToolContent(content: MessageContent): MessageContent {
  const value = unwrapToolContent(content);
  if (isTextBlock(value)) {
    return value.text;
  }
  if (!isContentBlockArray(value)) {
    return content;
  }
  return value.every(isTextBlock) ? value.map(({ text }) => text).join("") : value;
}
export function unwrapToolContent(input: unknown): unknown {
  const parsed = typeof input === "string" ? parseStructuredString(input) : input;
  if (isRecord(parsed)) {
    if (parsed["type"] === "content" && Array.isArray(parsed["value"])) {
      return parsed["value"];
    }
    if (Array.isArray(parsed["content"])) {
      return parsed["content"];
    }
  }
  return parsed;
}
function parseStructuredString(value: string): unknown {
  if (!/^\s*[[{]/u.test(value)) {
    return value;
  }
  try {
    const parsed: unknown = JSON.parse(value);
    return containsToolBlock(parsed) ? parsed : value;
  } catch (error) {
    if (error instanceof SyntaxError) {
      return value;
    }
    throw error;
  }
}
function containsToolBlock(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.some(containsToolBlock);
  }
  if (!isRecord(value)) {
    return false;
  }
  if (Array.isArray(value["content"])) {
    return containsToolBlock(value["content"]);
  }
  const type: unknown = value["type"];
  return (
    isTextBlock(value) ||
    (typeof type === "string" &&
      ["image", "image_url", "input_image", "file", "content"].includes(type))
  );
}
