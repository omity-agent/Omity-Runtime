import { expect, test } from "bun:test";

import { expect as browserExpect, type Locator } from "playwright/test";

import { uiBehavior } from "../../../../src/app/frontend/presentation/preferences";
import * as setup from "./preparationBrowser";
const { projectPaths, working: workingSession } = setup,
  open = setup.preparationFixture({
    files: {
      [Bun.resolveSync("#settings/interface/interaction.yaml", import.meta.dir)]:
        Bun.YAML.stringify({
          ...uiBehavior,
          recentSessions: setup.fixtureSessions.length,
          recentWorkspaces: projectPaths.length,
        }),
    },
  });
test.each(["wide", "compact"] as const)(
  "project selection stays independent of recent sessions in %s layout",
  async (layout) => {
    await using fixture = await open();
    const { page, projects, sessions, link, sessionList } = fixture,
      running = page.getByRole("region", { name: "近期" }),
      other = link("Other"),
      working = running.getByRole("link", { name: /Working/u }),
      selectedProject = projects.locator('button[aria-pressed="true"]'),
      expectProject = (path: string) =>
        browserExpect(selectedProject).toHaveAttribute("title", path),
      expectSessions = (count: number) =>
        browserExpect(sessions.getByRole("link")).toHaveCount(count);
    async function showSessions() {
      if (layout === "compact") await sessionList.click();
    }
    async function visit(target: Locator, url: RegExp) {
      await target.click();
      await browserExpect(page).toHaveURL(url);
      await showSessions();
    }
    await setup.setPreparationLayout(page, layout);
    await showSessions();
    await browserExpect(running.getByRole("link")).toHaveCount(3);
    await browserExpect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
    const scrollable = await page
      .locator("aside")
      .evaluate((element) =>
        [...element.querySelectorAll("*")]
          .filter((child) => ["auto", "scroll"].includes(getComputedStyle(child).overflowY))
          .map((child) => child.tagName),
      );
    expect(scrollable).toEqual(["NAV"]);
    await expectProject(projectPaths[0]);
    await visit(running.getByRole("link", { name: "Other" }), /#\/sessions\/other$/u);
    await expectSessions(2);
    await expectProject(projectPaths[0]);
    await projects.getByRole("button", { name: /beacon/u }).click();
    await expectSessions(1);
    const updatedAt = Math.floor(Date.now() / 1000) - 120;
    await setup.emitState(page, "session", { ...workingSession, status: "idle", updatedAt });
    await browserExpect(working.locator("time")).toHaveText("2分钟前");
    await browserExpect(other).toBeVisible();
    await visit(working, /#\/sessions\/working$/u);
    await browserExpect(running.getByRole("link")).toHaveCount(3);
    await browserExpect(other).toBeVisible();
    await expectProject(projectPaths[1]);
    await visit(other, /#\/sessions\/other$/u);
    await browserExpect(other).toHaveAttribute("aria-current", "page");
    await setup.emitState(page, "session", { ...workingSession, createdAt: 10 });
    await browserExpect(projects.getByRole("button").first()).toHaveAttribute(
      "title",
      projectPaths[0],
    );
    await expectProject(projectPaths[1]);
    await page.reload({ waitUntil: "networkidle" });
    await showSessions();
    await expectProject(projectPaths[1]);
    await setup.emitState(page, "restore", { sessions: setup.fixtureSessions.slice(0, 2) });
    await browserExpect(page).toHaveURL(/#\/new$/u);
    await showSessions();
    await browserExpect(projects.getByRole("button")).toHaveCount(1);
    await expectProject(projectPaths[0]);
    await expectSessions(2);
  },
  30_000,
);
test("compact layout keeps setup, navigation and message preview controls usable", async () => {
  await using fixture = await open();
  const { page, workspace, projects, sessionList, sessions, link } = fixture,
    profile = page.getByRole("combobox", { name: "Profile" }),
    toolbar = page.getByRole("banner"),
    credentials = toolbar.getByRole("link", { name: "管理通行密钥" }),
    create = toolbar.getByRole("link", { name: "新建会话" }),
    source = toolbar.getByRole("button", { name: "显示 Markdown 源码" }),
    recent = page.getByRole("button", { exact: true, name: projectPaths[0] }),
    next = page.getByRole("button", { exact: true, name: projectPaths[1] }),
    directory = await workspace.boundingBox(),
    configuration = await profile.boundingBox();
  expect(directory!.x + directory!.width).toBeLessThan(configuration!.x);
  expect((await next.boundingBox())!.x).toBeGreaterThan((await recent.boundingBox())!.x);
  await browserExpect(credentials).toBeVisible();
  await setup.setPreparationLayout(page, "compact");
  await browserExpect(page.locator("aside")).toBeHidden();
  expect((await page.locator("main").boundingBox())!.y).toBe((await toolbar.boundingBox())!.height);
  const expectToolbar = async () => {
    for (const item of [credentials, create, source]) await browserExpect(item).toBeVisible();
  };
  await expectToolbar();
  await browserExpect(create).toBeDisabled();
  expect((await workspace.boundingBox())!.y).toBeLessThan((await profile.boundingBox())!.y);
  await sessionList.click();
  await expectToolbar();
  await projects.getByRole("button", { name: /atlas/u }).click();
  await browserExpect(sessions.getByRole("link")).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const content = [
      '~~~svg\n<svg viewBox="0 0 20 20"><rect width="20" height="20" fill="#7ac"/></svg>\n~~~',
      "```mermaid\nflowchart RL\n  A[Start] --> B[Process] --> C[Review] --> D[Finish]\n```",
    ].join("\n\n"),
    svg = page.getByRole("figure", { name: "SVG 图表" }),
    mermaid = page.getByRole("figure", { name: "Mermaid 图表" }),
    diagrams = svg.or(mermaid);
  await fixture.transcript("working", { messages: [setup.message(1, "assistant", content)] });
  await link("Working").click();
  await browserExpect(diagrams).toHaveCount(2, { timeout: 15_000 });
  await browserExpect(svg.locator("svg > rect")).toBeVisible();
  const chart = mermaid.locator("svg"),
    start = chart.getByText("Start", { exact: true }),
    finish = chart.getByText("Finish", { exact: true });
  await browserExpect(start).toBeVisible();
  expect((await start.boundingBox())!.y).toBeLessThan((await finish.boundingBox())!.y);
  await setup.setPreparationLayout(page, "wide");
  await browserExpect
    .poll(async () => (await start.boundingBox())!.x < (await finish.boundingBox())!.x)
    .toBe(true);
  await setup.setPreparationLayout(page, "compact");
  await page.keyboard.down("Control");
  await browserExpect(diagrams).toHaveCount(2);
  await page.keyboard.up("Control");
  await source.click();
  await browserExpect(source).toHaveAttribute("aria-pressed", "true");
  await browserExpect(page.locator("article pre")).toHaveText(content);
  await browserExpect(diagrams).toHaveCount(0);
  await source.click();
  await browserExpect(diagrams).toHaveCount(2);
  await create.click();
  await browserExpect(create).toBeDisabled();
}, 30_000);
test("profile changes stay pending only for the originating session across navigation", async () => {
  await using fixture = await open();
  const { page, link } = fixture,
    confirm = page.getByRole("button", { name: "确认 Profile" }),
    profile = page.locator('select[name="session-profile"]'),
    release = Promise.withResolvers<void>(),
    endpoint = "**/api/sessions/history/profile",
    pending = page.waitForRequest(endpoint);
  await setup.emitState(page, "session", { ...workingSession, status: "idle" });
  await page.route(endpoint, async (route) => {
    await release.promise;
    await route.fulfill({
      json: { session: { ...setup.history, profile: "alternate" }, stateId: setup.nextStateId() },
    });
  });
  await link("History").click();
  await profile.selectOption("alternate");
  await confirm.click();
  try {
    await pending;
    await link("Working").click();
    await profile.selectOption("limited");
    await browserExpect(confirm).toBeEnabled();
    await link("History").click();
    await browserExpect(confirm).toHaveAttribute("aria-busy", "true");
  } finally {
    release.resolve();
  }
  await browserExpect(profile).toHaveValue("alternate");
  await browserExpect(confirm).toHaveAttribute("aria-busy", "false");
}, 30_000);
