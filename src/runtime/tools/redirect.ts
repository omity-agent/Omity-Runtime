import { Buffer } from "node:buffer";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { type MessageContent, ToolMessage } from "@langchain/core/messages";
import { isPlainObject as isRecord } from "es-toolkit";

import { localize } from "../../i18n/server";
import { resolveSessionPaths } from "../../infrastructure/configuration/sessionPaths";
import { reserveDirectory, writeUniqueFile } from "../../infrastructure/exclusiveCreation";
import { normalizeToolContent } from "./blocks";
import { outputTokenCount, toolOutputParts } from "./multimodal";
interface LargeToolOutputOptions {
  maxTokens: number;
  sessionId: string;
}
export async function redirectLargeToolOutput(
  message: ToolMessage,
  options: LargeToolOutputOptions,
) {
  const normalized = normalizeToolContent(message.content),
    parts = toolOutputParts(normalized),
    tokens = outputTokenCount(parts);
  if (tokens <= options.maxTokens) {
    return normalized === message.content ? message : copyToolMessage(message, normalized);
  }
  const outputPath = await writeLargeToolOutput(parts, options.sessionId),
    content = localize("runtime:output.tooLarge", { count: tokens, path: outputPath });
  return copyToolMessage(message, content, { path: outputPath, tokens });
}
function copyToolMessage(
  message: ToolMessage,
  content: MessageContent,
  largeOutput?: { path: string; tokens: number },
) {
  const artifact: unknown = message.artifact,
    copy = new ToolMessage({
      artifact,
      content,
      id: message.id,
      metadata: mergeMetadata(message.metadata, largeOutput),
      name: message.name,
      response_metadata: message.response_metadata,
      status: message.status,
      tool_call_id: message.tool_call_id,
    });
  copy.additional_kwargs = message.additional_kwargs;
  return copy;
}
function mergeMetadata(
  metadata: unknown,
  largeOutput: { path: string; tokens: number } | undefined,
) {
  if (metadata !== undefined && !isRecord(metadata)) {
    throw new Error(localize("runtime:output.metadataInvalid"));
  }
  return { ...metadata, ...(largeOutput ? { largeOutput } : {}) };
}
async function writeLargeToolOutput(parts: ReturnType<typeof toolOutputParts>, sessionId: string) {
  const root = join(resolveSessionPaths(sessionId).dir, "large_output"),
    first = parts[0];
  if (parts.length === 1 && first?.type === "text") {
    await mkdir(root, { recursive: true });
    return writeUniqueFile(root, ".txt", first.text);
  }
  const directory = join(root, await reserveDirectory(root)),
    path = join(directory, "output.txt"),
    fragments: string[] = [];
  let index = 0;
  try {
    for (const part of parts) {
      if (part.type === "text") {
        fragments.push(part.text);
        continue;
      }
      const name = `${(++index).toString()}.png`,
        bytes = Buffer.from(part.src.slice(part.src.indexOf(",") + 1), "base64");
      await new Bun.Image(bytes).png().write(join(directory, name));
      fragments.push(`![](./${name})`);
    }
    await writeFile(path, fragments.join(""));
    return path;
  } catch (error) {
    await rm(directory, { force: true, recursive: true });
    throw error;
  }
}
