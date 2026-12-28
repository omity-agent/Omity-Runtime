import { expect, test } from "bun:test";
import { rejects } from "node:assert/strict";

import { delegate, workerApp } from "./workerFixture";
test("child failures suspend the calling run and resume the pending delegation exactly once", async () => {
  const resumed = Promise.withResolvers<void>();
  await using app = workerApp((turn) => {
    if (turn === 1) {
      return delegate("waiting", "task");
    }
    if (turn === 2) {
      return Response.json(
        { error: { message: "child rejected", type: "invalid_request_error" } },
        { status: 400 },
      );
    }
    if (turn === 3) {
      resumed.resolve();
    }
    return undefined;
  });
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
test.each(["cancel", "delete", "cancelTool", "replay"] as const)(
  "%s settles the pending delegation once",
  async (operation) => {
    const started = Promise.withResolvers<void>(),
      release = Promise.withResolvers<void>();
    await using app = workerApp((turn) => {
      if (turn === 1) {
        return delegate("waiting", "task");
      }
      if (turn !== 2) {
        return undefined;
      }
      started.resolve();
      return release.promise;
    });
    const { controller } = app,
      owner = await app.createSession();
    try {
      await started.promise;
      const child = controller.sessions().find((item) => item.parentId === owner.id)!;
      if (operation === "replay") {
        await controller.control(owner.id, "force_pause");
        release.resolve();
        await controller.control(child.id, "running");
        await app.waitForRun(child.id);
        await controller.control(owner.id, "running");
      } else if (operation === "cancel") {
        await controller.control(child.id, "cancel");
      } else if (operation === "delete") {
        await controller.deleteSession(child.id);
      } else {
        controller.cancelTool(owner.id, "waiting");
        expect(controller.database.control(child.id)).toBe("pause");
      }
    } finally {
      release.resolve();
    }
    await app.waitForRun(owner.id);
    const tools = controller.database
      .history(owner.id)
      .filter((message) => message.role === "tool");
    expect(tools).toHaveLength(1);
    if (operation === "replay") {
      expect(tools[0]?.status).toBe("success");
      expect(tools[0]?.content).toContain("workflow answer");
      expect(app.requests).toHaveLength(4);
    } else {
      expect(tools[0]).toMatchObject({ status: "error", toolCallId: "waiting" });
      expect(tools[0]?.subagent).toBeUndefined();
    }
  },
);
