import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { settingsProfileNames } from "../../../../src/infrastructure/configuration/settings/context";
import { readDefinitionRecord } from "../../../../src/infrastructure/database/records/session/metadata";
import { json, liveApplication } from "../liveApplication";
test("idle sessions can move a profile to the top without changing frozen tool schemas", async () => {
  await using app = liveApplication();
  const profileDirectory = join(app.context.userDirectory, "profiles", "alternate");
  mkdirSync(profileDirectory, { recursive: true });
  writeFileSync(join(profileDirectory, "model.yaml"), "model: alternate-model\n");
  const { id } = await app.createSession({ message: "first question" });
  await app.waitForRun(id);
  const { database } = app.controller,
    before = readDefinitionRecord(database.db, id),
    switched = await fetch(
      `${app.url}/api/sessions/${id}/profile`,
      json({ profile: "alternate" }, "PUT"),
    );
  expect(switched.status).toBe(200);
  expect(await switched.json()).toMatchObject({ session: { id, profile: "alternate" } });
  const after = readDefinitionRecord(database.db, id);
  expect(database.profiles(id)).toEqual([...settingsProfileNames(app.context), "alternate"]);
  expect(after.prefix.model).toMatchObject({ model: "alternate-model" });
  expect(after.prefix.tools).toEqual(before.prefix.tools);
  const sent = await app.sendMessage(id, "second question", 0, "a1b2c3d4");
  expect(sent.status).toBe(200);
  await app.waitForRun(id);
  expect(app.requests).toMatchObject([{ model: "test" }, { model: "alternate-model" }]);
}, 15_000);
