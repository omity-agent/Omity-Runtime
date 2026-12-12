import type { ContentBlock, MessageContent } from "@langchain/core/messages";
import { isPlainObject as isRecord } from "es-toolkit";
interface ToolTextContent {
  text: string;
  isError: boolean;
  normalized: MessageContent;
  replaceText: (replacement: string) => MessageContent;
}
export function inspectToolTextContent(content: unknown): ToolTextContent | null {
  if (typeof content !== "string" && !isContentBlockArray(content)) {
    return null;
  }
  const { value, isError } = unwrapToolContent(content),
    blocks = isTextBlock(value) ? [value] : value;
  if (!isContentBlockArray(blocks)) {
    return typeof content === "string"
      ? {
          isError: false,
          normalized: content,
          replaceText: (replacement) => replacement,
          text: content,
        }
      : null;
  }
  const texts = blocks.filter(isTextBlock),
    text = texts.map((block) => block.text).join(""),
    mixed = texts.length !== blocks.length;
  return {
    isError,
    normalized: mixed ? blocks : text,
    replaceText: (replacement) => (mixed ? replaceTextBlocks(blocks, replacement) : replacement),
    text,
  };
}
function replaceTextBlocks(blocks: ContentBlock[], replacement: string): MessageContent {
  const firstText = blocks.findIndex(isTextBlock);
  if (firstText === -1) {
    return [{ text: replacement, type: "text" }, ...blocks];
  }
  return blocks.flatMap((block, index) => {
    if (!isTextBlock(block)) {
      return [block];
    }
    return index === firstText ? [{ text: replacement, type: "text" }] : [];
  });
}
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
export function unwrapToolContent(input: unknown): { value: unknown; isError: boolean } {
  const parsed = typeof input === "string" ? parseStructuredString(input) : input;
  if (isRecord(parsed) && Array.isArray(parsed["content"])) {
    return { isError: parsed["isError"] === true, value: parsed["content"] };
  }
  return { isError: false, value: parsed };
}
function parseStructuredString(value: string): unknown {
  if (!/^\s*[[{]/u.test(value)) {
    return value;
  }
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ||
      (isRecord(parsed) && (Array.isArray(parsed["content"]) || typeof parsed["type"] === "string"))
      ? parsed
      : value;
  } catch (error) {
    if (error instanceof SyntaxError) {
      return value;
    }
    throw error;
  }
}
