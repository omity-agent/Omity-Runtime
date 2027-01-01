import { expect, test } from "bun:test";

import { expect as browserExpect } from "playwright/test";

import { browserFixture, settleLayout } from "../scrolling/browserSession";
import {
  emitState,
  emptyTranscript,
  fixtureSessions,
  message,
  nextStateId,
  openPreparation,
} from "./preparationBrowser";
const browser = browserFixture();
test("session controls follow live status and Ctrl-click upgrades a pending pause", async () => {
  const fixture = await openPreparation(browser);
  await using page = fixture.page;
  const working = fixtureSessions[0]!,
    content = "A queued question",
    session = page.getByRole("region", { name: "项目会话" }).getByRole("link", { name: "Working" }),
    controls = page.getByRole("group", { name: "会话操作" }),
    pause = controls.getByRole("button", { exact: true, name: "暂停" }),
    resume = controls.getByRole("button", { name: "继续持续运行" }),
    step = controls.getByRole("button", { name: "向前一步" }),
    cancelPause = controls.getByRole("button", { name: "取消暂停" }),
    remove = controls.getByRole("button", { name: "删除会话" }),
    commands: unknown[] = [];
  await page.route("**/api/sessions/working/control", (route) => {
    const json: unknown = route.request().postDataJSON();
    commands.push(json);
    return route.fulfill({ json });
  });
  await page.route("**/api/sessions/working/transcript", (route) =>
    route.fulfill({ json: queuedTranscript(content, 1) }),
  );
  await session.click();
  await browserExpect(page.getByText(content, { exact: true })).toBeVisible();
  await browserExpect(pause).toBeEnabled();
  await pause.click();
  await browserExpect.poll(() => commands).toEqual([{ control: "pause" }]);
  await emitState(page, "session", { ...working, status: "pausing" });
  await browserExpect(session.getByLabel("正在暂停", { exact: true })).toBeVisible();
  await cancelPause.click({ modifiers: ["Control"] });
  await browserExpect.poll(() => commands.at(-1)).toEqual({ control: "force_pause" });
  await emitState(page, "session", { ...working, status: "paused", stepAvailable: true });
  await browserExpect(session.getByLabel("暂停", { exact: true })).toBeVisible();
  await browserExpect(resume).toBeEnabled();
  await browserExpect(step).toBeEnabled();
  await browserExpect(cancelPause).toHaveCount(0);
  await browserExpect(remove).toBeEnabled();
  await emitState(page, "session", { ...working, status: "stepping" });
  await browserExpect(session.getByLabel("单步执行中", { exact: true })).toBeVisible();
  await browserExpect(controls.getByRole("button", { name: "单步执行中" })).toBeDisabled();
  await browserExpect(remove).toBeDisabled();
  await pause.click({ modifiers: ["Control"] });
  await browserExpect
    .poll(() => commands)
    .toEqual([{ control: "pause" }, { control: "force_pause" }, { control: "force_pause" }]);
  const oldSnapshot = nextStateId();
  await emitState(page, "session", working);
  await browserExpect(session.getByLabel("接收中", { exact: true })).toBeVisible();
  await browserExpect(pause).toBeEnabled();
  await emitState(page, "session", { ...working, status: "idle" });
  await emitState(page, "restore", { sessions: fixtureSessions }, oldSnapshot);
  await browserExpect(session.getByLabel("空闲", { exact: true })).toBeVisible();
  await browserExpect(resume).toBeDisabled();
  await browserExpect(remove).toBeEnabled();
  expect(fixture.errors).toEqual([]);
}, 30_000);
test("sync bursts during a pending transcript request schedule one later snapshot", async () => {
  const fixture = await openPreparation(browser);
  await using page = fixture.page;
  const initial = page.waitForRequest("**/api/sessions/working/transcript"),
    release = Promise.withResolvers<void>(),
    latest = "Changed without a new stream event";
  let reads = 0;
  await page.route("**/api/sessions/working/transcript", async (route) => {
    const revision = ++reads;
    if (revision === 1) {
      await release.promise;
    }
    await route.fulfill({
      json: queuedTranscript(revision === 1 ? "Previous snapshot" : latest, revision),
    });
  });
  await page
    .getByRole("region", { name: "项目会话" })
    .getByRole("link", { name: "Working" })
    .click();
  try {
    await initial;
    await page.evaluate(() => {
      const sync = { data: '{"transcriptRevision":2}', lastEventId: "2" };
      for (let index = 0; index < 3; index += 1) {
        dispatchEvent(new MessageEvent("sync", sync));
      }
    });
    await settleLayout(page);
    expect(reads).toBe(1);
  } finally {
    release.resolve();
  }
  await browserExpect(page.getByText(latest, { exact: true })).toBeVisible();
  expect(reads).toBe(2);
  expect(fixture.errors).toEqual([]);
}, 30_000);
test.each(["queued", "persisted"])(
  "a %s Fork does not override another session",
  async (state) => {
    const fixture = await openPreparation(browser);
    await using page = fixture.page;
    const sessions = page.getByRole("region", { name: "项目会话" }),
      link = (name: string) => sessions.getByRole("link", { name }),
      control = "**/api/sessions/branch/control",
      materialize = "**/api/sessions/history/fork/materialize",
      pending = page.waitForRequest(materialize),
      applied = page.waitForResponse(control),
      release = Promise.withResolvers<void>(),
      stateId = nextStateId(),
      branch = { ...fixtureSessions[1]!, id: "branch", status: "paused", title: "Branch" } as const,
      history = [message(1, "user", "First"), message(2, "user", "Middle")],
      transcript =
        state === "queued"
          ? { ...queuedTranscript("Second", 1), messages: history }
          : { ...emptyTranscript, messages: [...history, message(3, "user", "Second")] };
    await page.route("**/api/sessions/history/transcript", (route) =>
      route.fulfill({ json: transcript }),
    );
    await page.route(materialize, async (route) => {
      await release.promise;
      await route.fulfill({ json: { session: branch, stateId } });
    });
    await page.route(control, (route) => route.fulfill({ json: { control: "running" } }));
    await link("History").click();
    const forks = page.getByRole("button", { exact: true, name: "Fork" }),
      fork = forks.last();
    await emitState(page, "session", { ...fixtureSessions[1]!, status: "streaming" });
    await browserExpect(fork).toBeDisabled();
    await emitState(page, "session", { ...fixtureSessions[1]!, status: "paused" });
    await fork.click();
    await browserExpect(page.locator(".cm-content")).toHaveText("Second");
    await browserExpect(page.getByText("First", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "继续持续运行" }).click();
    try {
      const id = state === "queued" ? { inputId: 1 } : { messageId: 3 };
      expect((await pending).postDataJSON()).toEqual({ ...id, side: "before" });
      await emitState(page, "session", { ...branch, status: "idle" });
      await link("History").click();
      await fork.click();
      const resume = page.getByRole("button", { name: "继续持续运行" });
      await browserExpect(resume).toBeDisabled();
      await link("History").click();
      await forks.first().click();
      await browserExpect(page.locator(".cm-content")).toHaveText("Middle");
      await browserExpect(resume).toBeEnabled();
      await link("Working").click();
      await browserExpect(page.locator(".cm-content")).toBeEditable();
    } finally {
      release.resolve();
    }
    await applied;
    await settleLayout(page);
    await browserExpect(link("Branch").getByLabel("空闲")).toBeVisible();
    await emitState(page, "deleted", { sessionId: branch.id });
    await emitState(page, "session", branch, stateId);
    await browserExpect(link("Branch")).toHaveCount(0);
    const restarted = fixtureSessions.map((session) => ({ ...session, status: "idle" as const }));
    await emitState(page, "restore", { sessions: restarted }, `${crypto.randomUUID()}:1`);
    await emitState(page, "session", fixtureSessions[0]!);
    await browserExpect(link("Working").getByLabel("空闲")).toBeVisible();
    await browserExpect(page).toHaveURL(/#\/sessions\/working$/u);
    expect(fixture.errors).toEqual([]);
  },
  30_000,
);
function queuedTranscript(content: string, transcriptRevision: number) {
  return {
    ...emptyTranscript,
    queue: [{ content, error: null, id: 1, status: "running", userMessageId: null }],
    transcriptRevision,
  };
}
