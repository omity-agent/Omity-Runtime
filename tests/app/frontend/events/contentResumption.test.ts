import { expect, test } from "bun:test";

import { expect as browserExpect } from "playwright/test";

import type { StreamEvent } from "../../../../src/domain/execution/streamEvent";
import { emptyTranscript, message, openPreparation } from "../composition/preparationBrowser";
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
    input: StreamEvent = {
      ...part,
      id: 2,
      kind: "tool_call_delta",
      value: { idDelta: "echo", index: 0, nameDelta: "echo" },
    },
    start: StreamEvent = { ...part, id: 3, kind: "tool_started", value: "echo" },
    delta = (event: StreamEvent) =>
      page.evaluate((data) => {
        dispatchEvent(
          new MessageEvent("delta", {
            data: JSON.stringify(data),
            lastEventId: data.id.toString(),
          }),
        );
      }, event);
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
        events: request < 3 ? [] : [input],
        messages: [{ ...message(1, "user", "run"), inputId: 1 }],
        queue,
        transcriptRevision: request - 1,
      },
    });
  });
  await page
    .getByRole("region", { name: "项目会话" })
    .getByRole("link", { name: "Working" })
    .click();
  await browserExpect(page.getByText("run", { exact: true })).toBeVisible();
  try {
    const sync = (revision: number) =>
      page.evaluate((cursor) => {
        dispatchEvent(new Event("open"));
        dispatchEvent(
          new MessageEvent("sync", {
            data: JSON.stringify({ transcriptRevision: cursor }),
            lastEventId: cursor.toString(),
          }),
        );
      }, revision);
    await sync(1);
    await pending.promise;
    await sync(2);
    await delta(start);
    stale.resolve();
    await waiting.promise;
    await settleLayout(page);
    expect(fixture.errors).toEqual([]);
  } finally {
    stale.resolve();
    release.resolve();
  }
  const stop = page.getByRole("button", { name: "终止工具" }),
    streaming = page.getByText("生成中", { exact: true }),
    next = { ...input, partId: "next" };
  await browserExpect(stop).toBeVisible();
  await delta({ ...next, id: 4, value: { idDelta: "second", index: 1, nameDelta: "echo" } });
  await browserExpect(streaming).toBeVisible();
  await delta({ ...next, id: 5, value: { index: 1, inputComplete: true } });
  await browserExpect(streaming).toHaveCount(0);
  await browserExpect(stop).toHaveCount(1);
  expect(fixture.errors).toEqual([]);
}, 30_000);
