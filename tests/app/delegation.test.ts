import { expect, test } from "bun:test";
import { rejects } from "node:assert/strict";

import { readDefinitionRecord } from "../../src/infrastructure/database/records/session/metadata";
import { fixtureTools } from "../support/builtins";
import { writeFixtureYaml } from "../support/configuration";
import { liveApplication } from "./http/liveApplication";
import { delegate, subagent } from "./workerFixture";

test.each(["pause", "force_pause"] as const)(
  "delegation isolates tools, resumes the same child, and cascades %s and deletion",
  async (pause) => {
    const followUp = pause === "pause" ? 3 : 4,
      started = Promise.withResolvers<void>(),
      release = Promise.withResolvers<void>();
    let childId: string,
      logicalId = "",
      turn = 0;
    await using app = liveApplication({
      async beforeReply() {
        turn += 1;
        if (turn === 1) {
          return delegate("first", "solve", " ");
        }
        if (turn === 2) {
          started.resolve();
          await release.promise;
        }
        if (turn === followUp) {
          return delegate("second", "check", logicalId);
        }
        return undefined;
      },
    });
    writeFixtureYaml(app.profileDirectory, "toolbox", {
      toolNameOverrides: { worker: subagent.name, [fixtureTools.choice.name]: "renamed_question" },
      toolboxes: { ...fixtureTools, subagent: { ...subagent, name: "worker" } },
    });
    const { controller } = app,
      parent = await app.createSession({ model: "custom" });
    try {
      await started.promise;
      const child = controller.sessions().find((session) => session.parentId === parent.id)!;
      childId = child.id;
      logicalId = readDefinitionRecord(controller.database.db, child.id).delegation!.logicalId;
      expect(app.requests[1]).toMatchObject({ model: "custom" });
      expect(app.requests[1]).toHaveProperty("tools", []);
      await controller.control(parent.id, pause);
      expect(controller.database.control(child.id)).toBe("pause");
    } finally {
      release.resolve();
    }
    await controller.control(parent.id, "running");
    await app.waitForRun(parent.id);
    expect(controller.sessions()).toHaveLength(2);
    expect(controller.database.history(childId).map((message) => message.role)).toEqual([
      "user",
      "assistant",
      "user",
      "assistant",
    ]);
    expect(JSON.stringify(app.requests[followUp - 1])).toContain(
      JSON.stringify(`${logicalId}\nworkflow answer`),
    );
    expect(JSON.stringify(app.requests[followUp])).toContain("check");
    await controller.control(parent.id, "pause");
    expect(controller.database.control(childId)).toBe("pause");
    await controller.deleteSession(parent.id);
    expect(controller.sessions()).toHaveLength(0);
  },
);
test("only the owning parent can continue or cascade to its children", async () => {
  let childId = "",
    turn = 0;
  await using app = liveApplication({
    beforeReply() {
      turn += 1;
      if (turn === 1 || turn === 3) {
        return Promise.resolve(delegate(`task-${turn.toString()}`, "work"));
      }
      if (turn === 6) {
        return Promise.resolve(delegate("unrelated", "unrelated", childId));
      }
      return Promise.resolve();
    },
  });
  writeFixtureYaml(app.profileDirectory, "toolbox", { toolboxes: { subagent } });
  const { controller } = app,
    owner = await app.createSession();
  await app.waitForRun(owner.id);
  const children = controller.sessions().filter((session) => session.parentId === owner.id);
  expect(children).toHaveLength(2);
  childId = readDefinitionRecord(controller.database.db, children[0]!.id).delegation!.logicalId;
  const other = await app.createSession();
  await app.waitForRun(other.id);
  expect(
    controller.database.history(other.id).find((message) => message.role === "tool"),
  ).toMatchObject({ status: "error" });
  expect(controller.database.history(children[0]!.id)).toHaveLength(2);
  await controller.control(owner.id, "pause");
  for (const child of children) {
    expect(controller.database.control(child.id)).toBe("pause");
  }
  await controller.deleteSession(owner.id);
  expect(controller.sessions().map((session) => session.id)).toEqual([other.id]);
});
test("a branch routes the same logical ID to the child prefix at the selected tool boundary", async () => {
  let logicalId = "",
    turn = 0;
  await using app = liveApplication({
    beforeReply() {
      turn += 1;
      if (turn === 1) {
        return Promise.resolve(delegate("first", "initial"));
      }
      if (turn === 3) {
        logicalId = app.controller
          .transcript(owner.id)
          .messages.find((message) => message.role === "tool")!
          .content.split("\n")[0]!;
        return Promise.resolve(delegate("second", "later", logicalId));
      }
      if (turn === 5) {
        return Promise.resolve(delegate("third", "other"));
      }
      return Promise.resolve();
    },
  });
  writeFixtureYaml(app.profileDirectory, "toolbox", { toolboxes: { subagent } });
  const { controller } = app,
    owner = await app.createSession();
  await app.waitForRun(owner.id);
  const calls = controller
      .transcript(owner.id)
      .messages.filter((message) => message.role === "assistant"),
    children = (id: string) => controller.sessions().filter((item) => item.parentId === id),
    branch = async (index: number, side: "before" | "after") =>
      (await controller.materializeFork(owner.id, { messageId: calls[index]!.id, side })).session;
  expect(children(owner.id)).toHaveLength(2);
  expect(children((await branch(0, "before")).id)).toHaveLength(0);
  const copy = await branch(1, "before"),
    cloned = children(copy.id);
  expect(cloned).toHaveLength(1);
  const childId = cloned[0]!.id;
  expect(controller.database.history(childId)).toHaveLength(2);
  expect(
    controller.database.history(copy.id).find((message) => message.role === "tool"),
  ).toMatchObject({ content: `${logicalId}\nworkflow answer` });
  const after = await branch(1, "after");
  expect(controller.database.history(children(after.id)[0]!.id)).toHaveLength(4);
  await controller.deleteSession(owner.id);
  await controller.control(copy.id, "running");
  await app.waitForRun(copy.id);
  expect(children(copy.id)).toHaveLength(1);
  expect(
    controller.database
      .history(childId)
      .filter((message) => message.role === "user")
      .map((message) => message.content),
  ).toEqual(["initial", "later"]);
  expect(
    controller.transcript(copy.id).messages.findLast((message) => message.role === "tool")?.content,
  ).toBe(`${logicalId}\nworkflow answer`);
});
test("child failures suspend the calling run and resume the pending delegation exactly once", async () => {
  const resumed = Promise.withResolvers<void>();
  let turn = 0;
  await using app = liveApplication({
    beforeReply() {
      turn += 1;
      if (turn === 3) {
        resumed.resolve();
      }
      if (turn === 1) {
        return Promise.resolve(delegate("first", "try once"));
      }
      if (turn === 2) {
        return Promise.resolve(
          Response.json(
            { error: { message: "child rejected", type: "invalid_request_error" } },
            { status: 400 },
          ),
        );
      }
      return Promise.resolve();
    },
  });
  writeFixtureYaml(app.profileDirectory, "toolbox", { toolboxes: { subagent } });
  const { controller } = app,
    owner = await app.createSession();
  await rejects(app.waitForRun(owner.id), /child rejected/u);
  const child = controller.sessions().find((item) => item.parentId === owner.id)!;
  expect(controller.database.control(owner.id)).toBe("pause");
  expect(controller.sessions().find((item) => item.id === owner.id)?.error).toEqual(child.error);
  expect(controller.database.history(owner.id).some((message) => message.role === "tool")).toBe(
    false,
  );
  await controller.control(owner.id, "running");
  await resumed.promise;
  await app.waitForRun(owner.id);
  expect(controller.sessions()).toHaveLength(2);
  expect(controller.database.history(child.id).map((message) => message.role)).toEqual([
    "user",
    "assistant",
  ]);
  expect(controller.database.history(owner.id).at(-2)).toMatchObject({
    role: "tool",
    status: "success",
  });
});
