import type { MessageContent } from "@langchain/core/messages";

import { localize } from "../../i18n/server";
import { toolOutputParts } from "../../runtime/tools/multimodal";
import type { ModelApi } from "../../types";
import type { StoredAssistantPart } from "./assistantContent";

type ToolResult = Extract<StoredAssistantPart, { type: "tool-result" }>["output"];

export function modelToolOutput(content: MessageContent, api: ModelApi): ToolResult {
  const parts = toolOutputParts(content);
  if (!parts.some((part) => part.type === "image")) {
    const first = parts[0];
    return { type: "text", value: first?.type === "text" ? first.text : "" };
  }
  let index = 0;
  if (api === "completions") {
    return {
      type: "text",
      value: parts
        .map((part) =>
          part.type === "text"
            ? part.text
            : localize("runtime:tool.imageUnsupportedByCompletions", { index: ++index }),
        )
        .join("\n\n"),
    };
  }
  const value: Extract<ToolResult, { type: "content" }>["value"] = [];
  for (const part of parts) {
    if (part.type === "text") {
      value.push(part);
      continue;
    }
    if (api === "generate-content") {
      value.push({
        text: localize("runtime:tool.imageReference", { index: ++index }),
        type: "text",
      });
    }
    value.push({
      data: { type: "url", url: new URL(part.src) },
      mediaType: part.mimeType,
      type: "file",
    });
  }
  return { type: "content", value };
}

export function toolResultValue(output: ToolResult) {
  return output.type === "execution-denied"
    ? (output.reason ?? localize("agent:stream.toolRejected"))
    : output.value;
}
export function toolResultContent(output: ToolResult): MessageContent {
  if (output.type === "content") {
    return toolOutputParts(output.value).map((part) =>
      part.type === "text" ? part : { image_url: part.src, type: "image_url" },
    );
  }
  const value = toolResultValue(output);
  return typeof value === "string" && output.type !== "json" && output.type !== "error-json"
    ? value
    : JSON.stringify(value);
}
