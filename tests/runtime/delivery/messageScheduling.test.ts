import { afterEach, expect, test } from "bun:test";

import { MockLanguageModelV4 } from "ai/test";

import { contentToText } from "../../../src/domain/conversation/content";
import { cleanupDatabaseDirs } from "../../support/database";
import { agentFixture, beforeHook, emptyTool, textResponse } from "../support/agentFixture";
afterEach(cleanupDatabaseDirs);
test("queued messages enter the first model request and each runs its before hook once", async () => {
  let hooks = 0;
  using fixture = agentFixture({
    hooks: [beforeHook("agent", "before")],
    tools: [
      emptyTool("before", () => {
        hooks += 1;
        return "ready";
      }),
    ],
  });
  const texts = ["initial", "queued one", "queued two"];
  fixture.start(...texts);
  await fixture.run();
  fixture.expectUserTurn(texts);
  expect(hooks).toBe(texts.length);
});
test("an arriving message waits for the active request without aborting or replaying it", async () => {
  const started = Promise.withResolvers<void>(),
    release = Promise.withResolvers<void>(),
    model = new MockLanguageModelV4({
      doStream: async () => {
        if (model.doStreamCalls.length === 1) {
          started.resolve();
          await release.promise;
          return textResponse("first reply");
        }
        return textResponse("updated reply");
      },
    });
  using fixture = agentFixture({ model });
  const { db } = fixture;
  fixture.start("initial");
  const running = fixture.run();
  try {
    await started.promise;
    db.appendUser("target", "arrived while running");
    expect(db.pendingInputs("target")).toHaveLength(1);
    expect(model.doStreamCalls).toHaveLength(1);
    expect(model.doStreamCalls[0]?.abortSignal?.aborted).toBe(false);
    release.resolve();
    await running;
    expect(model.doStreamCalls).toHaveLength(2);
    expect(model.doStreamCalls[1]?.prompt.at(-1)).toEqual({
      content: [{ text: "arrived while running", type: "text" }],
      role: "user",
    });
    expect(db.history("target").map(({ content }) => contentToText(content))).toEqual([
      "initial",
      "first reply",
      "arrived while running",
      "updated reply",
    ]);
    expect(db.nextInput("target")).toBeNull();
  } finally {
    release.resolve();
    await running;
  }
});
