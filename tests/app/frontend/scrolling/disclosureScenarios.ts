import { expect, test } from "bun:test";

import type { Locator, Page } from "playwright";

import * as scrolling from "./browserSession";
const trigger = 'button[data-part="trigger"]';
async function toggle(page: Page, button: Locator, delay?: number) {
  await button.click();
  if (delay === undefined) await page.waitForFunction(() => document.getAnimations().length === 0);
  else await page.waitForTimeout(delay);
  await scrolling.settleLayout(page);
}
async function measureDisclosure(page: Page, tool: "historical" | "stream") {
  const state = await page.evaluate(
    ({ selector, name }) => {
      const timeline = document.querySelector("#root > section"),
        buttons = [...document.querySelectorAll(selector)],
        historical = name === "historical",
        button = historical ? buttons[0] : buttons.find((node) => node.textContent === name),
        row = historical
          ? button?.parentElement?.parentElement
          : button?.closest("[data-transcript-index]"),
        content = row?.querySelector('[data-part="content"]');
      if (!timeline || !row || !content)
        throw new Error(`${name} tool did not mount its disclosure content`);
      const viewport = timeline.getBoundingClientRect(),
        { bottom, height, top } = content.getBoundingClientRect();
      return {
        contentHeight: height,
        contentVisible: bottom > viewport.top && top < viewport.bottom,
        imageHeight: content.querySelector("img")?.clientHeight,
        order: [...content.querySelectorAll("section:last-child pre, img")].map(
          (node) => node.tagName,
        ),
        rowHeight: row.getBoundingClientRect().height,
        viewportHeight: viewport.height,
      };
    },
    { selector: trigger, name: tool },
  );
  expect(state.contentVisible).toBe(true);
  return state;
}
export function disclosureScenarios(session: scrolling.BrowserSession) {
  test("collapsing and expanding the latest tool keeps the timeline and panels at the bottom", async () => {
    await using page = await session.open("append");
    const disclosure = page.locator('[data-part="trigger"][aria-expanded]').last();
    for (const expanded of [false, true]) {
      await toggle(page, disclosure);
      expect(await disclosure.getAttribute("aria-expanded")).toBe(String(expanded));
      await scrolling.expectFollowing(page);
    }
  }, 30_000);
  test("expanding a tool whose top is above the viewport keeps its output mounted", async () => {
    await using page = await session.open("expand");
    const bounds = await scrolling.visibleBounds(page.locator("#root > section")),
      buttons = page.locator(trigger);
    await page.mouse.move(bounds.x + bounds.width - 35, bounds.y + 50);
    for (let scroll = 0; scroll < 25; scroll += 1) {
      if ((await buttons.allTextContents()).includes("historical")) break;
      await scrolling.wheel(page, -100);
    }
    await scrolling.visibleBounds(buttons.first());
    await toggle(page, buttons.first(), 250);
    const state = await measureDisclosure(page, "historical");
    expect(state.order).toEqual(["PRE", "IMG", "PRE"]);
    expect(state.contentHeight).toBeGreaterThan(0);
  }, 30_000);
  test("expanding a tall tool at the bottom keeps the visible part mounted", async () => {
    await using page = await session.open("expand");
    const latest = page.locator(trigger).last();
    await toggle(page, latest, 500);
    await toggle(page, latest, 500);
    const state = await measureDisclosure(page, "stream");
    expect(state.rowHeight).toBeGreaterThan(state.viewportHeight);
    expect(state.contentHeight).toBeGreaterThan(state.viewportHeight);
    expect(state.imageHeight).toBeGreaterThan(0);
    expect(state.imageHeight).toBeLessThan(state.viewportHeight);
  }, 30_000);
}
