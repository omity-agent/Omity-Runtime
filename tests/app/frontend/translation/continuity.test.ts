import { expect, test } from "bun:test";
import { resolve } from "node:path";

import type { Page } from "playwright";

import type { TimelineMessage } from "../../../../src/app/frontend/timeline";
import {
  type ReasoningTranslation,
  reasoningTranslationSchema,
} from "../../../../src/contracts/transcript/records";
import { browserFixture, settleLayout } from "../scrolling/browserSession";
const session = browserFixture({ entrypoint: resolve(import.meta.dir, "reasoningPage.html") }),
  source = "First thought.",
  grown = `${source} Extra tail.`,
  translated = "已经翻译的思考。";
function message(id: string, content: string, streaming = true): TimelineMessage {
  return {
    content: "",
    createdAt: 1,
    id: id === "a" ? 1 : 2,
    key: id,
    parts: [
      { content, messageId: id, ...(streaming ? { streaming: true } : {}), type: "reasoning" },
    ],
    role: "assistant",
  };
}
async function open(saved: ReasoningTranslation[] = []) {
  const page = await session.openFixture("/", async (fixture) => {
    await fixture.route("**/api/sessions/*/reasoning-translation", async (route) => {
      const result = reasoningTranslationSchema.parse(route.request().postDataJSON());
      saved.push(result);
      await route.fulfill({ json: result });
    });
  });
  await page.waitForFunction(() => Boolean(globalThis.window.translationScenario));
  return page;
}
async function render(page: Page, messages: TimelineMessage[], id = "translation", enabled = true) {
  await page.evaluate((args) => globalThis.window.translationScenario.render(...args), [
    messages,
    id,
    enabled,
  ] as const);
  await settleLayout(page);
}
function waitForPending(page: Page, text: string) {
  return page.waitForFunction(
    (value) => globalThis.window.translationScenario.pending.some((item) => item.source === value),
    text,
  );
}
async function complete(page: Page, text: string, result: string) {
  await waitForPending(page, text);
  await page.evaluate((args) => globalThis.window.translationScenario.complete(...args), [
    text,
    result,
  ] as const);
  await page.waitForFunction(
    (value) => document.querySelector("section")?.textContent.includes(value),
    result,
  );
}
function streamingTest(
  name: string,
  run: (page: Page, saved: ReasoningTranslation[]) => Promise<void>,
) {
  test(
    name,
    async () => {
      const saved: ReasoningTranslation[] = [];
      await using page = await open(saved);
      await render(page, [message("a", source)]);
      await complete(page, source, translated);
      await page.evaluate((text) => globalThis.window.translationScenario.watch(text), source);
      await run(page, saved);
    },
    15_000,
  );
}
streamingTest("settling retains the translated prefix until completion", async (page) => {
  await render(page, [message("a", grown)]);
  expect(await page.locator("section").textContent()).toContain(`${translated} Extra tail.`);
  await render(page, [message("a", grown, false)]);
  expect(await page.locator("section").textContent()).toContain(`${translated} Extra tail.`);
  await complete(page, grown, "完整译文。");
  expect(await page.evaluate(() => globalThis.window.translationScenario.reversions)).toEqual([]);
});
streamingTest(
  "the next thought preserves the previous translation and save",
  async (page, saved) => {
    await render(page, [message("a", grown)]);
    await waitForPending(page, grown);
    await render(page, [message("a", grown, false), message("b", "Next thought.")]);
    expect(await page.locator("section").textContent()).toContain(translated);
    const persisted = page.waitForResponse(
      (response) =>
        response.url().endsWith("/reasoning-translation") &&
        reasoningTranslationSchema.parse(response.request().postDataJSON()).messageId === "a",
      { timeout: 4000 },
    );
    await complete(page, grown, "上一段的完整译文。");
    await complete(page, "Next thought.", "下一段译文。");
    await persisted;
    expect(saved.some((item) => item.messageId === "a" && item.source === grown)).toBe(true);
    expect(await page.locator("section").textContent()).toContain("上一段的完整译文。");
    expect(await page.evaluate(() => globalThis.window.translationScenario.reversions)).toEqual([]);
  },
);
streamingTest("a finished translation is saved without translating again", async (page, saved) => {
  const persisted = page.waitForResponse(
    (response) => response.url().endsWith("/reasoning-translation"),
    { timeout: 4000 },
  );
  await render(page, [message("a", source, false)]);
  await persisted;
  expect(saved).toHaveLength(1);
  expect(saved[0]).toMatchObject({ messageId: "a", source, translated });
  expect(await page.evaluate(() => globalThis.window.translationScenario.calls)).toEqual([source]);
  await render(page, [message("a", source, false), message("b", "Next thought.")]);
  await complete(page, "Next thought.", "下一段译文。");
  expect(await page.locator("section").textContent()).toContain(translated);
});
streamingTest("deferred updates never restore the original prefix", async (page) => {
  let content = source;
  for (let revision = 0; revision < 8; revision += 1) {
    content += ` Part ${revision.toString()}.`;
    await render(page, [message("a", content)]);
    await complete(page, content, `第 ${revision.toString()} 版译文。`);
  }
  expect(await page.evaluate(() => globalThis.window.translationScenario.reversions)).toEqual([]);
});
streamingTest("replacement text never reuses the previous translation", async (page) => {
  await render(page, [message("a", "Replacement thought.")]);
  expect(await page.locator("section").textContent()).toContain("Replacement thought.");
  expect(await page.locator("section").textContent()).not.toContain(translated);
  await complete(page, "Replacement thought.", "替换内容的译文。");
});
streamingTest("session changes isolate results and cancel unfinished work", async (page) => {
  await render(page, [message("a", grown)]);
  await page.waitForFunction(() => globalThis.window.translationScenario.pending.length === 1);
  await render(page, [message("a", source)], "another-session");
  expect(await page.locator("section").textContent()).toContain(source);
  expect(await page.locator("section").textContent()).not.toContain(translated);
  await complete(page, source, "另一个会话的译文。");
  expect(await page.evaluate(() => globalThis.window.translationScenario.pending)).toEqual([]);
});
test("saved reasoning matches the message and full source without a new translation", async () => {
  const saved: ReasoningTranslation[] = [];
  await using page = await open(saved);
  const entry = { messageId: "a", source, targetLanguage: "zh-CN", translated };
  await page.evaluate((item) => globalThis.window.translationScenario.restore([item]), entry);
  await render(page, [message("a", source, false)]);
  expect(await page.locator("section").textContent()).toContain(translated);
  expect(await page.evaluate(() => globalThis.window.translationScenario.calls)).toEqual([]);
  expect(saved).toEqual([]);
  await render(page, [message("a", grown)]);
  expect(await page.locator("section").textContent()).toContain(grown);
  await complete(page, grown, "完整译文。");
  await render(page, [message("b", source)]);
  expect(await page.locator("section").textContent()).toContain(source);
  await complete(page, source, "另一条译文。");
}, 15_000);

test("disabling automatic translation keeps saved translations in the preferred base language", async () => {
  await using page = await open();
  await page.evaluate(
    (entries) => globalThis.window.translationScenario.restore(entries),
    [
      { messageId: "a", source, targetLanguage: "fr", translated: "Autre langue." },
      { messageId: "a", source, targetLanguage: "zh-TW", translated },
    ],
  );
  await render(page, [message("a", source, false)], "translation", false);
  expect(await page.locator("section").textContent()).toContain(translated);
  expect(await page.evaluate(() => globalThis.window.translationScenario.calls)).toEqual([]);
}, 15_000);
