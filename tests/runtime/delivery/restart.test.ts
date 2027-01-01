import { afterEach, expect, test } from "bun:test";

import { MockLanguageModelV4 } from "ai/test";

import { acceptInputs } from "../../../src/domain/execution/workflow/transitions";
import { cleanupDatabaseDirs, makeDatabases, required } from "../../support/database";
import { agentFixture, beforeHook, emptyTool, toolResponse } from "../support/agentFixture";
afterEach(cleanupDatabaseDirs);
test("host reconstruction combines committed messages with newly queued input", async () => {
  using first = agentFixture();
  const { db } = first,
    initial = first.start("first");
  db.appendUser("target", "consumed before shutdown");
  db.transition("target", { kind: "begin", runId: initial.runId });
  db.checkpoint({ sessionId: "target", runId: initial.runId, version: 0 }, () =>
    acceptInputs("target", db.pendingInputs("target")),
  );
  db.appendUser("target", "queued before restart");
  db.transition("target", { kind: "pause", runId: initial.runId });
  first.executions.close();
  using resumed = agentFixture({ db });
  await resumed.resume();
  resumed.expectUserTurn(["first", "consumed before shutdown", "queued before restart"]);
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
  const roles = db.history("target").map((m) => m.role);
  expect(roles).toEqual(["user", "assistant", "tool", "assistant", "tool", "assistant"]);
  expect(db.nextInput("target")).toBeNull();
});
test("out-of-order tool commits survive interruption and resume in model order", async () => {
  const calls: string[] = [],
    handles = makeDatabases(2),
    gate = Promise.withResolvers<string>(),
    echo = emptyTool("echo", ({ callId }) => {
      calls.push(callId);
      return calls.length === 1 ? gate.promise : callId;
    });
  using db = required(handles[0]),
    reader = required(handles[1]),
    first = agentFixture({
      db,
      tools: [echo],
      model: new MockLanguageModelV4({
        doStream: toolResponse(["slow", "fast"].map((id) => ({ id, name: "echo" }))),
      }),
    });
  first.start("work");
  db.observe({
    stream: (_, event) => {
      if (event.kind === "tool_finished") {
        db.requestControl("target", "force_pause");
        first.context.notifications.notify("force_pause");
      }
    },
  });
  try {
    await first.runUntil(() => reader.nextInput("target")?.status === "paused");
    expect(() => reader.requestToolCancellation("target", "fast")).toThrow();
    using second = agentFixture({ db: reader, tools: [echo] });
    await second.resume();
    expect(calls).toEqual(["slow", "fast", "slow"]);
    const outputs = reader.history("target").flatMap((m) => (m.role === "tool" ? [m.content] : []));
    expect(outputs).toEqual(["slow", "fast"]);
    expect(reader.nextInput("target")).toBeNull();
  } finally {
    gate.resolve("released");
  }
});
test("a saved model result is replayed before accepting new input after projection fails", async () => {
  using first = agentFixture();
  const { db } = first;
  first.start("original");
  db.db.run(`CREATE TRIGGER interrupt_projection BEFORE INSERT ON messages
    WHEN json_extract(NEW.message_json,'$.role')='assistant'
    BEGIN SELECT RAISE(ABORT,'interrupted projection'); END`);
  await first.run();
  expect(db.nextInput("target")?.status).toBe("paused");
  expect(db.history("target")).toHaveLength(1);
  db.db.run("DROP TRIGGER interrupt_projection");
  db.appendUser("target", "later");
  using second = agentFixture({ db });
  await second.resume();
  second.expectUserTurn(["original", "later"]);
  expect(db.history("target").map((m) => m.role)).toEqual([
    "user",
    "assistant",
    "user",
    "assistant",
  ]);
});
