import { open, rm } from "node:fs/promises";
import { join } from "node:path";

import { createShortId } from "../domain/session/shortId";
import { hasErrorCode } from "../failures/thrownValues";
async function openUniqueFile(directory: string, suffix: string) {
  for (;;) {
    const path = join(directory, createShortId() + suffix);
    try {
      return { path, handle: await open(path, "wx") };
    } catch (error) {
      if (!hasErrorCode(error, "EEXIST")) {
        throw error;
      }
    }
  }
}
export async function writeUniqueFile(
  directory: string,
  suffix: string,
  content: string | Uint8Array,
) {
  const { path, handle } = await openUniqueFile(directory, suffix);
  try {
    await using file = handle;
    await file.writeFile(content);
    return path;
  } catch (error) {
    await rm(path, { force: true });
    throw error;
  }
}
