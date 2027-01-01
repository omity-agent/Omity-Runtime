import { afterEach, expect, test } from "bun:test";

import { MockLanguageModelV4 } from "ai/test";

import { cleanupDatabaseDirs } from "../../support/database";
import { agentFixture, beforeHook, emptyTool, toolResponse } from "../support/agentFixture";
afterEach(cleanupDatabaseDirs);
test("host reconstruction combines committed messages with newly queued input", async () => {
  using first = agentFixture();
  const { db } = first,
    initial = first.start("first");
  db.appendUser("target", "consumed before shutdown");
  db.consumeInputs("target", db.pendingInputs("target"), {
    next: { kind: "model" },
    runId: initial.runId,
    version: 0,
  });
  db.appendUser("target", "queued before restart");
  db.transition("target", { kind: "pause", runId: initial.runId });
  first.executions.close();
  using resumed = agentFixture({ db });
  await resumed.resume();
  const texts = ["first", "consumed before shutdown", "queued before restart"];
  resumed.expectUserTurn(texts);
});
test("a reserved hook resumes once and keeps the original sequential tool plan", async () => {
  const calls: string[] = [],
    hooks = [beforeHook("echo", "prepare", 1)],
    tools = [
      emptyTool("prepare", () => {
        calls.push("prepare");
        if (calls.length === 1) {
          first.context.controller.abort();
        }
        return "ready";
      }),
      emptyTool("echo", ({ callId }) => {
        calls.push(callId);
        return "done";
      }),
    ];
  using first = agentFixture({
    hooks,
    model: new MockLanguageModelV4({
      doStream: toolResponse(["one", "two"].map((id) => ({ id, name: "echo" }))),
    }),
    tools,
  });
  const { db } = first;
  first.start("run");
  first.context.settings.toolExecution.parallel = false;
  await first.run();
  expect(db.nextInput("target")?.status).toBe("paused");
  expect(calls).toEqual(["prepare"]);
  using second = agentFixture({ db, hooks, tools });
  await second.resume();
  expect(calls).toEqual(["prepare", "prepare", "one", "two"]);
  expect(db.history("target").map((m) => m.role)).toEqual([
    "user",
    "assistant",
    "tool",
    "assistant",
    "tool",
    "assistant",
  ]);
  expect(db.nextInput("target")).toBeNull();
});
