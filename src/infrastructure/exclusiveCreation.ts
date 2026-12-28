import { mkdir, open, rm } from "node:fs/promises";
import { join } from "node:path";

import { createShortId } from "../domain/session/shortId";
import { hasErrorCode } from "../failures/thrownValues";
async function createExclusive<T>(create: (id: string) => Promise<T>) {
  for (;;) {
    const id = createShortId();
    try {
      return { id, value: await create(id) };
    } catch (error) {
      if (!hasErrorCode(error, "EEXIST")) {
        throw error;
      }
    }
  }
}
export async function reserveDirectory(parent: string) {
  await mkdir(parent, { recursive: true });
  const { id } = await createExclusive((name) => mkdir(join(parent, name)));
  return id;
}
export async function writeUniqueFile(
  directory: string,
  suffix: string,
  content: string | Uint8Array,
) {
  const pathFor = (id: string) => join(directory, id + suffix),
    { id, value } = await createExclusive((name) => open(pathFor(name), "wx")),
    path = pathFor(id);
  try {
    await using file = value;
    await file.writeFile(content);
    return path;
  } catch (error) {
    await rm(path, { force: true });
    throw error;
  }
}
