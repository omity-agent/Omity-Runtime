import { expect, test } from "bun:test";
import { rejects } from "node:assert/strict";

import { assistantMessage, userMessage } from "../../../src/domain/conversation/messages";
import { createPredictionFixture } from "./modelFixture";
test("a new reply replaces an in-flight prediction and all readers receive the new result", async () => {
  await using value = await createPredictionFixture(),
    first = await value.blockRequest();
  const latest = ["新回复的建议一", "新回复的建议二"];
  await value.appendTurn();
  value.replyWith(latest);
  expect(await value.get()).toEqual(latest);
  first.release();
  expect(await first.pending).toEqual(latest);
  expect(await value.get()).toEqual(latest);
  expect(value.requests).toHaveLength(2);
});
test("a late completion cannot persist suggestions after a new user input", async () => {
  await using value = await createPredictionFixture(),
    first = await value.blockRequest();
  value.database.appendUser(value.sessionId, "新输入");
  first.release();
  expect(await first.pending).toEqual([]);
  expect(value.persisted()).toBeNull();
});
test("prediction examples adapt when the configured sample count changes", async () => {
  await using value = await createPredictionFixture();
  const { prediction } = value.settings;
  if (!prediction?.enabled) {
    throw new Error("The fixture must enable prediction");
  }
  expect(await value.get()).toEqual(value.replies);
  prediction.sampleCount = 2;
  await value.appendTurn();
  expect(await value.get()).toEqual(value.replies);
  const request = JSON.stringify(value.requests[1]);
  expect(request).toContain("历史回复");
  expect(request).toContain("当前回复");
});
test("model failures are visible to callers and do not prevent a subsequent retry", async () => {
  await using value = await createPredictionFixture();
  value.respondWith(() =>
    Promise.resolve(
      Response.json({ error: { message: "prediction unavailable" } }, { status: 500 }),
    ),
  );
  await rejects(value.get(), { message: /prediction unavailable/u });
  value.replyWith();
  expect(await value.get()).toEqual(value.replies);
  expect(value.requests).toHaveLength(2);
});
test.each([
  { replies: [" ", "可用文本"] },
  { replies: ["缺少候选"] },
  { replies: ["第一条", "第二条", "多余候选"] },
])("invalid candidates are rejected instead of being persisted: %j", async ({ replies }) => {
  await using value = await createPredictionFixture();
  value.replyWith(replies);
  await rejects(value.get());
  expect(value.persisted()).toBeNull();
});
test("shutdown aborts generation and prevents later database writes", async () => {
  await using value = await createPredictionFixture(),
    first = await value.blockRequest();
  await value.service.close();
  expect(await first.pending).toEqual([]);
  expect(await value.get()).toEqual([]);
});
test.each([
  userMessage("尚未回答", "unanswered"),
  assistantMessage(" ", "empty-assistant"),
  assistantMessage(
    [
      { text: "正在调用工具", type: "text" },
      { input: {}, toolCallId: "call-1", toolName: "lookup", type: "tool-call" },
    ],
    "tool-assistant",
  ),
])("incomplete conversation endings do not trigger predictions: %j", async (ending) => {
  await using value = await createPredictionFixture();
  await value.database.syncHistory(value.sessionId, [
    ...value.database.history(value.sessionId).slice(0, -1),
    ending,
  ]);
  expect(await value.get()).toEqual([]);
  expect(value.requests).toHaveLength(0);
});
