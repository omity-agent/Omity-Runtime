import { afterEach, expect, test } from "bun:test";

import { MockLanguageModelV4 } from "ai/test";
import { z } from "zod";

import { processInput } from "../../../src/runtime/consumeInputs";
import { contentToText } from "../../../src/runtime/content";
import { defineTool } from "../../../src/runtime/tools/contract";
import { cleanupDatabaseDirs, required, workspace } from "../../support/database";
import { agentFixture, toolResponse } from "../support/agentFixture";
afterEach(cleanupDatabaseDirs);
test("host reconstruction combines committed messages with newly queued input", async () => {
  using first = agentFixture();
  const { db } = first;
  db.resetSession("target", workspace);
  db.appendUser("target", "first");
  const initial = required(db.nextInput("target"));
  db.appendUser("target", "consumed before shutdown");
  db.consumeInputs("target", db.pendingInputs("target"), {
    next: { kind: "model" },
    runId: initial.runId,
    version: 0,
  });
  db.appendUser("target", "queued before restart");
  db.pauseRun("target", initial.runId);
  first.executions.close();
  using resumed = agentFixture({ db });
  db.setControl("target", "running");
  await processInput(resumed.context, required(db.nextInput("target")));
  const texts = ["first", "consumed before shutdown", "queued before restart"];
  expect(resumed.model.doStreamCalls).toHaveLength(1);
  expect(
    resumed.model.doStreamCalls[0]?.prompt.filter(({ role }) => role === "user"),
  ).toMatchObject(texts.map((text) => ({ content: [{ text, type: "text" }], role: "user" })));
  expect(
    db
      .history("target")
      .filter((message) => message.role === "user")
      .map(({ content }) => contentToText(content)),
  ).toEqual(texts);
  expect(db.nextInput("target")).toBeNull();
});

test("a reserved hook resumes once and keeps the original sequential tool plan", async () => {
  const calls: string[] = [],
    hooks = [
      {
        id: "limited",
        input: {},
        mode: "silent" as const,
        runLimit: 1,
        target: "echo",
        tool: "prepare",
        when: "before" as const,
      },
    ],
    tools = [
      defineTool(
        () => {
          calls.push("prepare");
          if (calls.length === 1) {
            first.context.controller.abort();
          }
          return "ready";
        },
        { name: "prepare", schema: z.object({}) },
      ),
      defineTool(
        (_, config) => {
          calls.push(config.callId);
          return "done";
        },
        { name: "echo", schema: z.object({}) },
      ),
    ];
  using first = agentFixture({
    hooks,
    model: new MockLanguageModelV4({
      doStream: toolResponse(["one", "two"].map((id) => ({ id, name: "echo" }))),
    }),
    tools,
  });
  const { db } = first;
  db.resetSession("target", workspace);
  db.appendUser("target", "run");
  first.context.settings.toolExecution.parallel = false;
  await processInput(first.context, required(db.nextInput("target")));
  expect(db.nextInput("target")?.status).toBe("paused");
  expect(calls).toEqual(["prepare"]);
  using second = agentFixture({ db, hooks, tools });
  db.setControl("target", "running");
  await processInput(second.context, required(db.nextInput("target")));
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
