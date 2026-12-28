import { expect, test } from "bun:test";

import { expect as browserExpect } from "playwright/test";

import { emptyTranscript, openPreparation } from "../composition/preparationBrowser";
import { browserFixture, settleLayout } from "../scrolling/browserSession";
const browser = browserFixture();
test("reconnection waits for missed tool input before replaying a live start", async () => {
  const fixture = await openPreparation(browser);
  await using page = fixture.page;
  const release = Promise.withResolvers<void>(),
    waiting = Promise.withResolvers<void>(),
    stale = Promise.withResolvers<void>(),
    pending = Promise.withResolvers<void>(),
    part = { inputId: 1, messageId: "response", partId: "call" },
    queue = [{ content: "run", error: null, id: 1, status: "running", userMessageId: 1 }],
    input = {
      ...part,
      id: 2,
      kind: "tool_call_delta",
      value: { idDelta: "echo", index: 0, nameDelta: "echo" },
    },
    start = { ...part, id: 3, kind: "tool_started", value: "echo" };
  let reads = 0;
  await page.route("**/sessions/working/transcript", async (route) => {
    const request = ++reads;
    if (request === 2) {
      pending.resolve();
      await stale.promise;
    } else if (request > 2) {
      waiting.resolve();
      await release.promise;
    }
    await route.fulfill({
      json: {
        ...emptyTranscript,
        eventCursor: request < 3 ? 1 : 2,
        events: request < 3 ? [] : [input],
        messages: [
          {
            content: "run",
            createdAt: 1,
            id: 1,
            inputId: 1,
            reasoning: "",
            role: "user",
            toolCalls: [],
          },
        ],
        queue,
        transcriptRevision: request === 1 ? 0 : 1,
      },
    });
  });
  await page
    .getByRole("region", { name: "项目会话" })
    .getByRole("link", { name: "Working" })
    .click();
  await browserExpect(page.getByText("run", { exact: true })).toBeVisible();
  try {
    const sync = (eventCursor: number) =>
      page.evaluate((cursor) => {
        dispatchEvent(new Event("open"));
        dispatchEvent(
          new MessageEvent("sync", {
            data: JSON.stringify({ eventCursor: cursor, transcriptRevision: 1 }),
            lastEventId: cursor.toString(),
          }),
        );
      }, eventCursor);
    await sync(1);
    await pending.promise;
    await sync(2);
    await page.evaluate(
      (event) =>
        dispatchEvent(new MessageEvent("delta", { data: JSON.stringify(event), lastEventId: "3" })),
      start,
    );
    stale.resolve();
    await waiting.promise;
    await settleLayout(page);
    expect(fixture.errors).toEqual([]);
  } finally {
    stale.resolve();
    release.resolve();
  }
  await browserExpect(page.getByRole("button", { name: "终止工具" })).toBeVisible();
  expect(fixture.errors).toEqual([]);
}, 30_000);
