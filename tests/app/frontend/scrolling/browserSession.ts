import { afterAll, beforeAll, expect } from "bun:test";
import { resolve } from "node:path";

import { type Browser, chromium, type Locator, type Page } from "playwright";

import { serveFrontend } from "../../../../scripts/frontend/bundle";
import { regressionViewport, scrollingBrowser } from "../../../support/browserOptions";
type FixtureOptions = Parameters<typeof serveFrontend>[0];
export class BrowserSession {
  private readonly resources = new AsyncDisposableStack();
  private browser?: Browser;
  private origin?: string;
  constructor(private readonly options?: FixtureOptions) {}
  async start() {
    const server = this.resources.use(await serveFrontend(this.options));
    this.origin = server.url.origin;
    const browser = await chromium.launch({
      ...scrollingBrowser,
      channel: process.env["OMITY_TEST_BROWSER_CHANNEL"],
    });
    this.resources.defer(() => browser.close());
    this.browser = browser;
  }
  async open(mode: string) {
    const page = await this.openFixture(`/?mode=${mode}`);
    await page.waitForFunction(
      () => Object.hasOwn(globalThis, "scrolling") && document.querySelectorAll("pre").length === 3,
    );
    await settleLayout(page);
    return page;
  }
  async openFixture(path: string, setup?: (page: Page) => Promise<void>) {
    if (!this.browser || !this.origin) {
      throw new Error("Browser fixture session has not started");
    }
    await using cleanup = new AsyncDisposableStack();
    const page = cleanup.use(
      await this.browser.newPage({ locale: "en-US", viewport: regressionViewport }),
    );
    await setup?.(page);
    await page.goto(`${this.origin}${path}`, { waitUntil: "networkidle" });
    cleanup.move();
    return page;
  }
  stop() {
    return this.resources.disposeAsync();
  }
}
export function browserFixture(options?: FixtureOptions) {
  const session = new BrowserSession(options);
  beforeAll(() => session.start(), 60_000);
  afterAll(() => session.stop());
  return session;
}
export async function settleLayout(page: Page) {
  await page.evaluate(async () => {
    for (let frame = 0; frame < 4; frame += 1) await new Promise(requestAnimationFrame);
  });
}
export async function advance(page: Page, count = 1) {
  for (let i = 0; i < count; i += 1) {
    await page.evaluate(() => globalThis.window.scrolling.advance());
    await settleLayout(page);
  }
}
export function streamingFixture() {
  return browserFixture({ entrypoint: resolve(import.meta.dir, "streamingPage.html") });
}
export async function scrollGaps(page: Page, expectedCount?: number) {
  await using snapshot = await page.waitForFunction((count) => {
    const elements = [...document.querySelectorAll("#root > section, pre")];
    if (count !== undefined && elements.length !== count) return undefined;
    return elements.map((node) => node.scrollHeight - node.clientHeight - node.scrollTop);
  }, expectedCount);
  return (await snapshot.jsonValue())!;
}
export async function expectFollowing(page: Page, count?: number) {
  const gaps = await scrollGaps(page, count);
  expect(gaps.filter((gap) => !(gap <= 1))).toEqual([]);
  if (count !== undefined) expect(gaps).toHaveLength(count);
}
export async function wheel(page: Page, delta: number) {
  await page.mouse.wheel(0, delta);
  await settleLayout(page);
}
export async function visibleBounds(locator: Locator) {
  const bounds = await locator.boundingBox();
  if (!bounds) throw new Error(`${locator.toString()} is not visible`);
  return bounds;
}
