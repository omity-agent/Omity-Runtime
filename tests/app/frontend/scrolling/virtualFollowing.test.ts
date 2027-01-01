import { expect, test } from "bun:test";

import type { Locator, Page } from "playwright";

import * as scrolling from "./browserSession";
import { disclosureScenarios } from "./disclosureScenarios";
const session = scrolling.streamingFixture(),
  scrollTop = (locator: Locator) => locator.evaluate((element) => element.scrollTop);
async function resize(page: Page, width: number) {
  await page.setViewportSize({ height: 900, width });
  await scrolling.settleLayout(page);
}
async function resumeFollowing(page: Page) {
  await scrolling.wheel(page, 100_000);
  await scrolling.advance(page);
  await scrolling.expectFollowing(page);
}
test.each(["tools", "timeline"])(
  "virtual %s keep following through streaming remeasurement without user input",
  async (mode) => {
    await using page = await session.open(mode);
    const errors: Error[] = [];
    page.on("pageerror", (error) => errors.push(error));
    for (let revision = 9; revision <= 58; revision += 1) {
      await scrolling.advance(page);
      await scrolling.expectFollowing(page, 4);
    }
    expect(errors).toEqual([]);
  },
  30_000,
);
test("scrolling up a tool pauses only that panel and returning to the bottom resumes it", async () => {
  await using page = await session.open("append");
  const panel = page.locator("pre").first();
  await panel.hover();
  await scrolling.wheel(page, -160);
  const top = await scrollTop(panel);
  await scrolling.advance(page, 5);
  expect(await scrollTop(panel)).toBeCloseTo(top, 0);
  expect((await scrolling.scrollGaps(page))[0]).toBeLessThanOrEqual(1);
  await panel.hover();
  await resumeFollowing(page);
}, 30_000);
test.each(["wheel", "keyboard", "scrollbar"])(
  "intentional timeline scrolling with %s remains paused until returning to the bottom",
  async (input) => {
    await using page = await session.open("append");
    const viewport = page.locator("#root > section"),
      bounds = await scrolling.visibleBounds(viewport),
      x = bounds.x + bounds.width - 35,
      y = bounds.y + bounds.height / 2;
    if (input === "wheel") {
      await page.mouse.move(x, y);
      await page.mouse.wheel(0, -240);
    } else if (input === "keyboard") {
      await page.keyboard.press("Tab");
      expect(await viewport.evaluate((element) => element === document.activeElement)).toBe(true);
      await page.keyboard.press("PageUp");
    } else {
      const scrollbarX = bounds.x + bounds.width - 5;
      await page.mouse.move(scrollbarX, bounds.y + bounds.height - 35);
      await page.mouse.down();
      await page.mouse.move(scrollbarX, bounds.y + bounds.height - 200, { steps: 10 });
      const gap = await viewport.evaluate(
        (node) => node.scrollHeight - node.clientHeight - node.scrollTop,
      );
      expect(gap).toBeGreaterThan(1);
      await page.mouse.up();
    }
    await scrolling.settleLayout(page);
    await scrolling.settleLayout(page);
    expect((await scrolling.scrollGaps(page))[0]).toBeGreaterThan(1);
    await scrolling.advance(page, 3);
    expect((await scrolling.scrollGaps(page))[0]).toBeGreaterThan(1);
    await page.mouse.move(x, y);
    await resumeFollowing(page);
  },
  30_000,
);
test("wrapping code after viewport resizes preserves bottom following", async () => {
  await using page = await session.open("append");
  for (const width of [900, 1680, 1200, 1440]) {
    await resize(page, width);
    await scrolling.expectFollowing(page);
  }
}, 30_000);
disclosureScenarios(session);
test("tool images fit the transcript and open at natural size without moving it", async () => {
  await using page = await session.open("images");
  const images = page.locator("button img");
  for (const viewportWidth of [1440, 820]) {
    await resize(page, viewportWidth);
    const [wide, small, tall, portrait] = await page.evaluate(async () =>
      Promise.all(
        [...document.querySelectorAll<HTMLImageElement>("button img")].map(async (image) => {
          await image.decode();
          const { width, height, top } = image.getBoundingClientRect();
          return { height, panel: image.closest("section")!.clientWidth, top, width };
        }),
      ),
    );
    expect(wide!.width).toBeCloseTo(wide!.panel, 0);
    expect(wide!.width / wide!.height).toBeCloseTo(8 / 3);
    expect(small).toMatchObject({ height: 24, width: 32 });
    expect(tall!.height).toBeLessThan(600);
    expect(tall!.height / tall!.width).toBeCloseTo(5);
    expect(tall!.top).toBe(small!.top);
    expect(portrait!.width).toBeLessThanOrEqual(portrait!.panel);
  }
  const timeline = page.locator("#root > section"),
    position = await scrollTop(timeline),
    dialog = page.getByRole("dialog");
  await images.nth(2).click();
  const preview = dialog.locator("img");
  await preview.waitFor();
  expect(await preview.evaluate((node) => node.clientHeight)).toBeLessThanOrEqual(900);
  await dialog.getByRole("button").first().click();
  expect(await preview.boundingBox()).toMatchObject({ height: 3000, width: 600 });
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  expect(await scrollTop(timeline)).toBeCloseTo(position, 0);
}, 30_000);
