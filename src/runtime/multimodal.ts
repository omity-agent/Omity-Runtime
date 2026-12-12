import { isPlainObject as isRecord } from "es-toolkit";

import { localize } from "../i18n/server";
import type { ModelApi } from "../types";
import { isTextBlock, parseStructuredString } from "./outputText";
interface ToolImage {
  src: string;
  mimeType: string;
}
export function modelToolOutput(content: unknown, api: ModelApi) {
  const images: ToolImage[] = [],
    fragments: string[] = [];
  collectToolParts(content, images, fragments);
  const text = fragments.join("");
  if (images.length === 0) {
    return { type: "text" as const, value: text };
  }
  if (api === "completions") {
    const notice = localize("runtime:tool.imagesUnsupportedByCompletions", {
      count: images.length,
    });
    return { type: "text" as const, value: [text, notice].filter(Boolean).join("\n\n") };
  }
  return {
    type: "content" as const,
    value: [
      ...(text ? [{ text, type: "text" as const }] : []),
      ...images.map(({ mimeType, src }) => ({
        data: { type: "url" as const, url: new URL(src) },
        mediaType: mimeType,
        type: "file" as const,
      })),
    ],
  };
}
export function extractToolImages(content: unknown) {
  const images: ToolImage[] = [];
  collectToolParts(content, images);
  return images;
}
function collectToolParts(value: unknown, images: ToolImage[], fragments?: string[]) {
  const content = parseStructuredString(value);
  if (Array.isArray(content)) {
    for (const part of content) {
      collectToolParts(part, images, fragments);
    }
  } else if (isRecord(content)) {
    if (Array.isArray(content["content"])) {
      collectToolParts(content["content"], images, fragments);
      return;
    }
    const image = readImage(content);
    if (image) {
      images.push(image);
    } else if (fragments) {
      fragments.push(isTextBlock(content) ? content.text : JSON.stringify(content));
    }
  } else if (fragments && content != null) {
    if (
      typeof content !== "string" &&
      typeof content !== "number" &&
      typeof content !== "boolean" &&
      typeof content !== "bigint"
    ) {
      throw new TypeError(
        localize("runtime:tool.contentTypeUnsupported", { contentType: typeof content }),
      );
    }
    fragments.push(String(content));
  }
}
function readImage(value: Record<string, unknown>): ToolImage | null {
  if (value["type"] === "image") {
    const { data } = value,
      mimeType = value["mimeType"] ?? value["mime_type"];
    if (typeof data === "string" && typeof mimeType === "string") {
      return { mimeType, src: `data:${mimeType};base64,${data}` };
    }
  }
  if (value["type"] !== "image_url" && value["type"] !== "input_image") {
    return null;
  }
  const raw = value["image_url"],
    src: unknown = typeof raw === "string" ? raw : isRecord(raw) ? raw["url"] : null;
  return typeof src === "string" ? parseImageDataUrl(src) : null;
}
function parseImageDataUrl(src: string): ToolImage | null {
  const match = /^data:(?<mimeType>[^;,]+)(?:;[^,]*)*;base64,/i.exec(src);
  return match?.groups?.["mimeType"] ? { mimeType: match.groups["mimeType"], src } : null;
}
