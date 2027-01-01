import { isPlainObject } from "es-toolkit";
import { set } from "es-toolkit/compat";

import type { ModelApi } from "../../../domain/settings/adapters";

type Block = Record<string, unknown>;
function blocks(value: unknown): Block[] {
  return Array.isArray(value) ? value.filter(isPlainObject) : [];
}
function openAiDetail(model: string) {
  if (
    model.startsWith("gpt-4") ||
    /^gpt-5(?:\.[0-3])?(?![\d.])/u.test(model) ||
    /^o[134]\b/u.test(model)
  ) {
    return "high";
  }
  return "original";
}
export function configureImageInputs(api: ModelApi, body: Block, model: string) {
  const name = model.split("/").at(-1)!.toLowerCase();
  if (api === "messages") {
    return;
  }
  if (api === "generate-content") {
    configureGeminiParts(body, name);
    return;
  }
  if (api === "interactions" && /^gemini-[12]\b/u.test(name)) {
    return;
  }
  const detail = openAiDetail(name);
  for (const item of blocks(body[api === "completions" ? "messages" : "input"])) {
    if (api === "interactions") {
      const parts =
        item["type"] === "function_result" ? blocks(item["result"]) : blocks(item["content"]);
      for (const part of [item, ...parts]) {
        if (part["type"] === "image") {
          part["resolution"] = "ultra_high";
        }
      }
    } else if (api === "completions") {
      for (const part of blocks(item["content"])) {
        const image = part["image_url"];
        if (part["type"] === "image_url" && isPlainObject(image)) {
          image["detail"] = detail;
        }
      }
    } else {
      const output =
        item["type"] === "function_call_output" || item["type"] === "custom_tool_call_output";
      for (const part of blocks(item[output ? "output" : "content"])) {
        if (part["type"] === "input_image") {
          part["detail"] = detail;
        }
      }
    }
  }
}
function configureGeminiParts(body: Block, model: string) {
  for (const content of blocks(body["contents"])) {
    if (content["role"] === "model") {
      continue;
    }
    for (const part of blocks(content["parts"])) {
      const response = part["functionResponse"],
        media = isPlainObject(response) ? blocks(response["parts"]) : [part];
      for (const file of media) {
        const data = file["inlineData"] ?? file["fileData"];
        if (!isPlainObject(data) || !String(data["mimeType"]).startsWith("image/")) {
          continue;
        }
        if (/^gemini-[12]\b/u.test(model)) {
          set(body, "generationConfig.mediaResolution", "MEDIA_RESOLUTION_HIGH");
          return;
        }
        file["mediaResolution"] = { level: "MEDIA_RESOLUTION_ULTRA_HIGH" };
      }
    }
  }
}
