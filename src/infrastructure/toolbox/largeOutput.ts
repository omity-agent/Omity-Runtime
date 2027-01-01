import { Buffer } from "node:buffer";
import { rm } from "node:fs/promises";

import { contentToText } from "../../domain/conversation/content";
import type { ToolMessage } from "../../domain/conversation/messages";
import { outputParts, type ToolOutputSnapshot } from "../../domain/conversation/toolContent";
import type { AgentSettings } from "../../domain/settings/definition";
import { outputTokenCount } from "../../domain/tools/multimodal";
import { localize } from "../../i18n/server";
import { ensureTempDirectory } from "../configuration/storagePaths";
import { writeUniqueFile } from "../exclusiveCreation";

type Parts = ToolOutputSnapshot["parts"];
export async function redirectLargeToolOutput(
  message: ToolMessage,
  { maxTokens, maxImagePixels, tempKey }: AgentSettings["toolOutput"] & { tempKey: string },
): Promise<ToolMessage> {
  const parts = outputParts(message.content),
    tokens = outputTokenCount(parts);
  if (tokens <= maxTokens && typeof message.content === "string") {
    return message;
  }
  await using rollback = new AsyncDisposableStack();
  const save = async (suffix: string, content: Parameters<typeof writeUniqueFile>[2]) => {
      const root = ensureTempDirectory(`${tempKey}/large_output`),
        path = await writeUniqueFile(root, suffix, content);
      rollback.defer(() => rm(path, { force: true }));
      return path;
    },
    output: Parts = [];
  let textSaved = false,
    imageSaved = false;
  for (const part of parts) {
    if (part.type === "text") {
      if (tokens <= maxTokens) {
        output.push(part);
      } else if (!textSaved) {
        const path = await save(".txt", contentToText(parts));
        output.push({
          type: "text",
          text: localize("runtime:output.textTooLarge", { count: tokens, path }),
        });
        textSaved = true;
      }
      continue;
    }
    const bytes = Buffer.from(part.src.slice(part.src.indexOf(",") + 1), "base64"),
      { format, height, width } = await new Bun.Image(bytes, {
        maxPixels: Number.MAX_SAFE_INTEGER,
      }).metadata();
    if (width * height <= maxImagePixels) {
      output.push(part);
    } else {
      const path = await save(`.${format}`, bytes);
      output.push({
        type: "text",
        text: localize("runtime:output.imageTooLarge", { path }),
      });
      imageSaved = true;
    }
  }
  if (!textSaved && !imageSaved) {
    return message;
  }
  const content = mergeAdjacentText(output);
  rollback.move();
  return { ...message, content, largeOutputTokens: tokens };
}
function mergeAdjacentText(parts: Parts) {
  const merged: Parts = [];
  for (const part of parts) {
    const previous = merged.at(-1);
    if (part.type === "text" && previous?.type === "text") {
      merged[merged.length - 1] = { type: "text", text: `${previous.text}\n${part.text}` };
    } else {
      merged.push(part);
    }
  }
  return merged.length === 1 && merged[0]?.type === "text" ? merged[0].text : merged;
}
