import { expect, test } from "bun:test";
import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { raceSignal } from "race-signal";

import { tempDirectory } from "../../../src/infrastructure/configuration/storagePaths";
import { readTempKey } from "../../../src/infrastructure/database/session/folders";
import { liveApplication } from "./liveApplication";
test("temporary file cleanup preserves an in-flight model request and rejects unknown sessions", async () => {
  const requested = Promise.withResolvers<void>(),
    reply = Promise.withResolvers<void>();
  await using app = liveApplication({
    beforeReply: () => {
      requested.resolve();
      return reply.promise;
    },
  });
  const { id } = await app.createSession(),
    tempDir = tempDirectory(readTempKey(app.controller.database.db, id)),
    clean = (session: string) =>
      fetch(`${app.url}/api/sessions/${session}/temporary-files`, { method: "DELETE" });
  try {
    await raceSignal(requested.promise, AbortSignal.timeout(5000));
    writeFileSync(join(tempDir, "scratch.txt"), "temporary");
    const response = await clean(id);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ skipped: [] });
    expect(readdirSync(tempDir)).toEqual([]);
    expect(app.controller.sessions()).toMatchObject([{ id, status: "waiting" }]);
    expect(app.controller.transcript(id)).toMatchObject({
      control: "running",
      queue: [{ status: "running" }],
    });
  } finally {
    reply.resolve();
  }
  await app.waitForRun(id);
  expect(app.controller.sessions()).toMatchObject([{ id, status: "idle" }]);
  expect((await clean("cleanup-unknown")).status).toBe(404);
}, 15_000);
