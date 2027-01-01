import { expect, test } from "bun:test";
import { rejects } from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { AppRegistry } from "../../src/app/registry";
import { materializeAppFork } from "../../src/app/runtime/sessions/provision";
import { abbreviateHomePath } from "../../src/infrastructure/configuration/configuredPath";
import { tempDirectory } from "../../src/infrastructure/configuration/storagePaths";
import { readTempKey, reserveTempFolder } from "../../src/infrastructure/database/session/folders";
import { runTransaction } from "../../src/infrastructure/database/sqlite/connection";
import { writeFixtureYaml } from "../support/configuration";
import { delegate, subagent } from "./delegation/workerFixture";
import { liveApplication } from "./http/liveApplication";
test("a fork keeps shared attachments until the last committed deletion", async () => {
  await using app = liveApplication();
  const { controller } = app,
    { database } = controller,
    { db } = database,
    message = "read {{file:a1b2c3d4:notes.txt}}",
    submission = {
      attachments: [{ file: new File(["attachment"], "notes.txt"), id: "a1b2c3d4" }],
      history: [{ assistant: "received", user: message }],
      message,
      workspace: app.root,
    };
  await rejects(controller.createSession({ ...submission, attachments: [] }));
  expect(readdirSync(join(app.root, "home", "temp"))).toEqual([]);
  const source = (await controller.createSession(submission)).session.id;
  await app.waitForRun(source);
  const directory = tempDirectory(readTempKey(db, source)),
    messages = controller.transcript(source).messages.filter((item) => item.role === "user"),
    point = { messageId: messages[1]!.id, side: "before" as const },
    path = messages[0]!.content.slice("read ".length);
  expect(dirname(directory)).toBe(join(app.root, "home", "temp"));
  expect(messages[1]!.content).toBe(messages[0]!.content);
  expect(readdirSync(directory)).toEqual(["attachments"]);
  expect(readdirSync(join(directory, "attachments"))).toHaveLength(1);
  const registry = new AppRegistry(db);
  await rejects(
    materializeAppFork(database, registry, source, point, () => Promise.reject(new Error("pause"))),
  );
  expect(new AppRegistry(db).list()).toHaveLength(1);
  const copy = (await controller.materializeFork(source, point)).session.id;
  expect(readTempKey(db, copy)).toBe(readTempKey(db, source));
  await controller.deleteSession(source);
  const status = () => controller.sessions()[0]?.status,
    before = controller.events.stateId;
  expect(() =>
    runTransaction(db, () => {
      database.requestControl(copy, "running");
      database.deleteSession(copy);
      throw new Error("rollback");
    }),
  ).toThrow("rollback");
  expect(status()).toBe("paused");
  expect(controller.events.stateId).toBe(before);
  runTransaction(db, () => {
    database.requestControl(copy, "step");
    expect(status()).toBe("paused");
    expect(controller.events.stateId).toBe(before);
  });
  expect(status()).toBe("stepping");
  expect(controller.events.stateId).not.toBe(before);
  expect(readFileSync(path, "utf8")).toBe("attachment");
  await controller.deleteSession(copy);
  expect(existsSync(directory)).toBe(false);
  expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
});
test("nested folders are shared by cloned children and kept empty by manual cleanup", async () => {
  let turn = 0;
  await using app = liveApplication({
    beforeReply: () => Promise.resolve(++turn === 1 ? delegate("first", "work") : undefined),
  });
  const { controller, profileDirectory } = app,
    { db } = controller.database,
    prompts = join(profileDirectory, "prompts");
  mkdirSync(prompts, { recursive: true });
  writeFileSync(join(prompts, "temp.md"), "Use ${temp}/work and ${temp}/logs");
  writeFixtureYaml(profileDirectory, "agent", { prompts: ["temp.md"], skills: { enabled: false } });
  writeFixtureYaml(profileDirectory, "toolbox", { toolboxes: { subagent } });
  const { id } = await app.createSession();
  await app.waitForRun(id);
  const child = (parentId: string) =>
      controller.sessions().find((item) => item.parentId === parentId)!.id,
    directory = (session: string) => tempDirectory(readTempKey(db, session)),
    root = directory(id),
    nested = directory(child(id)),
    messageId = controller.transcript(id).messages.find((item) => item.role === "assistant")!.id,
    copy = (await controller.materializeFork(id, { messageId, side: "after" })).session.id;
  expect(dirname(nested)).toBe(root);
  const pairs = [
    [id, copy],
    [child(id), child(copy)],
  ] as const;
  for (const [index, [source, fork]] of pairs.entries()) {
    const path = abbreviateHomePath(directory(source)).replaceAll("\\", "/"),
      content = `Use ${path}/work and ${path}/logs`;
    expect(JSON.stringify(app.requests[index])).toContain(content);
    for (const session of [source, fork]) {
      expect(controller.transcript(session).messages[0]).toMatchObject({ content, role: "system" });
    }
  }
  expect(directory(child(copy))).toBe(nested);
  writeFileSync(join(nested, "scratch"), "child");
  writeFileSync(join(root, "scratch"), "parent");
  await controller.deleteSession(id);
  expect(readFileSync(join(nested, "scratch"), "utf8")).toBe("child");
  expect(await controller.clearTemporaryFiles(copy)).toEqual({ skipped: [] });
  expect(readdirSync(nested)).toEqual([]);
  expect(readdirSync(root)).toHaveLength(1);
  await controller.deleteSession(child(copy));
  expect(existsSync(nested)).toBe(false);
  expect(existsSync(root)).toBe(true);
  await controller.deleteSession(copy);
  expect(existsSync(root)).toBe(false);
});
test("registry restoration is independent of disk contents and stale reservations are reclaimed", async () => {
  await using app = liveApplication();
  const { id } = await app.createSession();
  await app.waitForRun(id);
  const { db } = app.controller.database,
    key = readTempKey(db, id);
  rmSync(tempDirectory(key), { recursive: true });
  expect(new AppRegistry(db).require(id).tempKey).toBe(key);
  await app.controller.clearTemporaryFiles(id);
  const orphan = tempDirectory(reserveTempFolder(db, key));
  await app.controller.close();
  expect(existsSync(orphan)).toBe(false);
  const path = tempDirectory(key);
  expect(existsSync(path)).toBe(true);
});
