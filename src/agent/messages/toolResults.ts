import { localize } from "../../i18n/server";
import { outputParts, type ToolContent } from "../../runtime/tools/output";
import type { ModelApi } from "../../types";
import type { AssistantPart } from "./conversation";

type ToolResult = Extract<AssistantPart, { type: "tool-result" }>["output"];

export function modelToolOutput(content: ToolContent, api: ModelApi): ToolResult {
  const parts = outputParts(content);
  if (!parts.some((part) => part.type === "image")) {
    return {
      type: "text",
      value: parts.map((part) => (part.type === "text" ? part.text : "")).join(""),
    };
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
