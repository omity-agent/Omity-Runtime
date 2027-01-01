import { expect, test } from "bun:test";

import { expect as browserExpect } from "playwright/test";

import { settleLayout } from "../scrolling/browserSession";
import * as setup from "./preparationBrowser";
const open = setup.preparationFixture();
test("session controls follow live status and Ctrl-click upgrades a pending pause", async () => {
  await using fixture = await open();
  const { page, link } = fixture,
    working = setup.working,
    content = "A queued question",
    session = link("Working"),
    controls = page.getByRole("group", { name: "会话操作" }),
    button = (name: string, exact = false) => controls.getByRole("button", { name, exact }),
    pause = button("暂停", true),
    resume = button("继续持续运行"),
    step = button("向前一步"),
    cancelPause = button("取消暂停"),
    remove = button("删除会话"),
    expectStatus = (name: string) =>
      browserExpect(session.getByLabel(name, { exact: true })).toBeVisible(),
    commands: unknown[] = [];
  await page.route("**/api/sessions/working/control", (route) => {
    const json: unknown = route.request().postDataJSON();
    commands.push(json);
    return route.fulfill({ json });
  });
  await fixture.transcript("working", queuedTranscript(content, 1));
  await session.click();
  await browserExpect(page.getByText(content, { exact: true })).toBeVisible();
  await browserExpect(pause).toBeEnabled();
  await pause.click();
  await browserExpect.poll(() => commands).toEqual([{ control: "pause" }]);
  await setup.emitState(page, "session", { ...working, status: "pausing" });
  await expectStatus("正在暂停");
  await cancelPause.click({ modifiers: ["Control"] });
  await browserExpect.poll(() => commands.at(-1)).toEqual({ control: "force_pause" });
  await setup.emitState(page, "session", { ...working, status: "paused", stepAvailable: true });
  await expectStatus("暂停");
  await browserExpect(resume).toBeEnabled();
  await browserExpect(step).toBeEnabled();
  await browserExpect(cancelPause).toHaveCount(0);
  await browserExpect(remove).toBeEnabled();
  await setup.emitState(page, "session", { ...working, status: "stepping" });
  await expectStatus("单步执行中");
  await browserExpect(button("单步执行中")).toBeDisabled();
  await browserExpect(remove).toBeDisabled();
  await pause.click({ modifiers: ["Control"] });
  await browserExpect
    .poll(() => commands)
    .toEqual([{ control: "pause" }, { control: "force_pause" }, { control: "force_pause" }]);
  const oldSnapshot = setup.nextStateId();
  await setup.emitState(page, "session", working);
  await expectStatus("接收中");
  await browserExpect(pause).toBeEnabled();
  await setup.emitState(page, "session", { ...working, status: "idle" });
  await setup.emitState(page, "restore", { sessions: setup.fixtureSessions }, oldSnapshot);
  await expectStatus("空闲");
  await browserExpect(resume).toBeDisabled();
  await browserExpect(remove).toBeEnabled();
}, 30_000);
test("sync bursts during a pending transcript request schedule one later snapshot", async () => {
  await using fixture = await open();
  const { page, link } = fixture,
    endpoint = "**/api/sessions/working/transcript",
    initial = page.waitForRequest(endpoint),
    release = Promise.withResolvers<void>(),
    latest = "Changed without a new stream event";
  let reads = 0;
  await page.route(endpoint, async (route) => {
    const revision = ++reads;
    if (revision === 1) await release.promise;
    await route.fulfill({
      json: queuedTranscript(revision === 1 ? "Previous snapshot" : latest, revision),
    });
  });
  await link("Working").click();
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
}, 30_000);
test.each(["queued", "persisted"])(
  "a %s Fork does not override another session",
  async (state) => {
    await using fixture = await open();
    const { page, link, forks, editors: editor } = fixture,
      fork = forks.last(),
      resume = page.getByRole("button", { name: "继续持续运行" }),
      control = "**/api/sessions/branch/control",
      materialize = "**/api/sessions/history/fork/materialize",
      pending = page.waitForRequest(materialize),
      applied = page.waitForResponse(control),
      release = Promise.withResolvers<void>(),
      stateId = setup.nextStateId(),
      branch = { ...setup.history, id: "branch", status: "paused", title: "Branch" } as const,
      history = [setup.message(1, "user", "First"), setup.message(2, "user", "Middle")],
      transcript =
        state === "queued"
          ? { ...queuedTranscript("Second", 1), messages: history }
          : { messages: [...history, setup.message(3, "user", "Second")] };
    await fixture.transcript("history", transcript);
    await page.route(materialize, async (route) => {
      await release.promise;
      await route.fulfill({ json: { session: branch, stateId } });
    });
    await page.route(control, (route) => route.fulfill({ json: { control: "running" } }));
    await link("History").click();

    await setup.emitState(page, "session", { ...setup.history, status: "streaming" });
    await browserExpect(fork).toBeDisabled();
    await setup.emitState(page, "session", { ...setup.history, status: "paused" });
    await fork.click();
    await browserExpect(editor).toHaveText("Second");
    await browserExpect(page.getByText("First", { exact: true })).toBeVisible();
    await resume.click();
    try {
      const id = state === "queued" ? { inputId: 1 } : { messageId: 3 };
      expect((await pending).postDataJSON()).toEqual({ ...id, side: "before" });
      await setup.emitState(page, "session", { ...branch, status: "idle" });
      await link("History").click();
      await fork.click();
      await browserExpect(resume).toBeDisabled();
      await link("History").click();
      await forks.first().click();
      await browserExpect(editor).toHaveText("Middle");
      await browserExpect(resume).toBeEnabled();
      await link("Working").click();
      await browserExpect(editor).toBeEditable();
    } finally {
      release.resolve();
    }
    await applied;
    await settleLayout(page);
    await browserExpect(link("Branch").getByLabel("空闲")).toBeVisible();
    await setup.emitState(page, "deleted", { sessionId: branch.id });
    await setup.emitState(page, "session", branch, stateId);
    await browserExpect(link("Branch")).toHaveCount(0);
    const restarted = setup.fixtureSessions.map((session) => ({
      ...session,
      status: "idle" as const,
    }));
    await setup.emitState(page, "restore", { sessions: restarted }, `${crypto.randomUUID()}:1`);
    await setup.emitState(page, "session", setup.working);
    await browserExpect(link("Working").getByLabel("空闲")).toBeVisible();
    await browserExpect(page).toHaveURL(/#\/sessions\/working$/u);
  },
  30_000,
);
function queuedTranscript(content: string, transcriptRevision: number) {
  return {
    ...setup.emptyTranscript,
    queue: [{ content, error: null, id: 1, status: "running" as const, userMessageId: null }],
    transcriptRevision,
  };
}
