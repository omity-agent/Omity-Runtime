import { Buffer } from "node:buffer";

import { isPlainObject as isRecord } from "es-toolkit";

import { localize } from "../../i18n/server";
import type { ToolOutputSnapshot } from "../../types";
import { countTokens } from "../tokenizer";
import { isTextBlock, unwrapToolContent } from "./blocks";
type OutputPart = ToolOutputSnapshot["parts"][number];
type ToolImage = Extract<OutputPart, { type: "image" }>;

export function outputTokenCount(parts: OutputPart[]) {
  return parts.reduce(
    (total, part) => (part.type === "text" ? total + countTokens(part.text) : total),
    0,
  );
}

export function toolOutputParts(value: unknown) {
  const parts: OutputPart[] = [];
  collect(value);
  return parts;

  function collect(input: unknown) {
    const content = unwrapToolContent(input);
    if (Array.isArray(content)) {
      for (const child of content) {
        collect(child);
      }
    } else if (isRecord(content)) {
      const image = readImage(content);
      if (image) {
        parts.push(image);
      } else {
        appendText(isTextBlock(content) ? content.text : JSON.stringify(content));
      }
    } else if (content != null) {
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
      appendText(String(content));
    }
  }
  function appendText(text: string) {
    const last = parts.at(-1);
    if (last?.type === "text") {
      last.text += text;
    } else if (text) {
      parts.push({ text, type: "text" });
    }
  }
}
function readImage(value: Record<string, unknown>): ToolImage | undefined {
  const { type, data } = value;
  if (type === "image") {
    const mimeType = value["mimeType"] ?? value["mime_type"];
    if (typeof data === "string" && typeof mimeType === "string") {
      return inlineImage(mimeType, data);
    }
  }
  if (type === "file" && isRecord(data)) {
    const mimeType = value["mediaType"];
    if (data["type"] === "url") {
      return parseImageDataUrl(String(data["url"]));
    }
    if (data["type"] === "data" && typeof mimeType === "string" && mimeType.startsWith("image/")) {
      const bytes: unknown = data["data"];
      if (typeof bytes === "string") {
        return inlineImage(mimeType, bytes);
      }
      if (bytes instanceof ArrayBuffer || bytes instanceof Uint8Array) {
        return inlineImage(mimeType, Buffer.from(new Uint8Array(bytes)).toString("base64"));
      }
    }
  }
  if (type === "image_url" || type === "input_image") {
    const raw = value["image_url"],
      src: unknown = isRecord(raw) ? raw["url"] : raw;
    return typeof src === "string" ? parseImageDataUrl(src) : undefined;
  }
  return undefined;
}
function inlineImage(mimeType: string, data: string): ToolImage {
  return { mimeType, src: `data:${mimeType};base64,${data}`, type: "image" };
}
function parseImageDataUrl(src: string): ToolImage | undefined {
  const match = /^data:(?<mimeType>image\/[^;,]+)(?:;[^,]*)?;base64,/i.exec(src),
    mimeType = match?.groups?.["mimeType"];
  return mimeType ? { mimeType, src, type: "image" } : undefined;
}
