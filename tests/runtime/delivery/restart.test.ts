import { afterEach, expect, test } from "bun:test";

import { HumanMessage } from "@langchain/core/messages";
import { tool } from "@langchain/core/tools";
import { MockLanguageModelV4 } from "ai/test";
import { z } from "zod";

import { processInput } from "../../../src/runtime/consumeInputs";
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
      .filter((message) => HumanMessage.isInstance(message))
      .map(({ text }) => text),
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
      tool(
        () => {
          calls.push("prepare");
          if (calls.length === 1) {
            first.context.controller.abort();
          }
          return "ready";
        },
        { name: "prepare", schema: z.object({}) },
      ),
      tool(
        (_, config) => {
          calls.push(z.object({ id: z.string() }).parse(config.toolCall).id);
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
  expect(db.history("target").map((m) => m.type)).toEqual([
    "human",
    "ai",
    "tool",
    "ai",
    "tool",
    "ai",
  ]);
  expect(db.nextInput("target")).toBeNull();
});
