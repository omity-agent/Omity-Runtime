import { Buffer } from "node:buffer";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { ToolMessage } from "../../domain/conversation/messages";
import { outputParts } from "../../domain/conversation/toolContent";
import { outputTokenCount } from "../../domain/tools/multimodal";
import { localize } from "../../i18n/server";
import { ensureTempDirectory } from "../configuration/storagePaths";
import { reserveDirectory, writeUniqueFile } from "../exclusiveCreation";
interface LargeToolOutputOptions {
  maxTokens: number;
  tempKey: string;
}
export async function redirectLargeToolOutput(
  message: ToolMessage,
  options: LargeToolOutputOptions,
) {
  const parts = outputParts(message.content),
    tokens = outputTokenCount(parts);
  if (tokens <= options.maxTokens) {
    return message;
  }
  const path = await writeLargeToolOutput(parts, options.tempKey);
  return {
    ...message,
    content: localize("runtime:output.tooLarge", { count: tokens, path }),
    largeOutputTokens: tokens,
  };
}
async function writeLargeToolOutput(parts: ReturnType<typeof outputParts>, tempKey: string) {
  const root = ensureTempDirectory(`${tempKey}/large_output`),
    first = parts[0];
  if (parts.length === 1 && first?.type === "text") {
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
