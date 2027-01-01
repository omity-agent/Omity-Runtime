import { test } from "bun:test";

import type { Locator } from "playwright";
import { expect } from "playwright/test";

import {
  messageSubmissionSchema,
  sessionSubmissionSchema,
} from "../../../../src/contracts/composition/submission";
import * as setup from "./preparationBrowser";

const open = setup.preparationFixture(),
  messages: [string, string] = ["earlier question", "recent question"],
  predictions: [string, string] = ["next question", "another question"],
  draft = "unfinished current question";

async function start(
  fixture: Awaited<ReturnType<typeof open>>,
  kind: string,
  editor = fixture.editors,
) {
  const { page } = fixture;
  if (kind === "session") await page.goto(`${page.url().split("#")[0]}#/sessions/history`);
  await expect(editor).toBeEditable();
  return editor;
}

async function move(editor: Locator, key: "ArrowUp" | "ArrowDown", expected?: string) {
  await editor.press(key === "ArrowUp" ? "ControlOrMeta+Home" : "ControlOrMeta+End");
  await editor.press(key);
  if (expected !== undefined) await expect(editor).toHaveText(expected);
}

test.each(["new", "session"])(
  "%s input traverses suggestions in both directions without saving previews",
  async (kind) => {
    await using fixture = await open({ messages, predictions });
    const { page } = fixture,
      editor = await start(fixture, kind),
      [earlier, recent] = messages,
      [next, another] = predictions;
    await editor.press("ArrowUp");
    await expect(editor).toHaveText(recent);
    await move(editor, "ArrowDown");
    await expect(editor.locator(".cm-placeholder")).toBeVisible();
    await editor.fill(draft);
    for (const text of [recent, earlier, earlier]) await move(editor, "ArrowUp", text);
    for (const text of [recent, draft]) await move(editor, "ArrowDown", text);
    if (kind === "session") {
      for (const text of [next, another, another]) await move(editor, "ArrowDown", text);
      for (const text of [next, draft]) await move(editor, "ArrowUp", text);
    }
    await move(editor, "ArrowUp");
    await page.evaluate(() => globalThis.dispatchEvent(new Event("pagehide")));
    await page.reload({ waitUntil: "networkidle" });
    await expect(editor).toHaveText(draft);
    await move(editor, "ArrowDown");
    await editor.fill("edited selection");
    await move(editor, "ArrowUp");
    await move(editor, "ArrowDown", "edited selection");
  },
  30_000,
);

test("arrows preserve multiline editing and selections away from document boundaries", async () => {
  await using fixture = await open({ messages, predictions });
  const editor = await start(fixture, "session"),
    multiline = "first line\nsecond line\nlast line",
    displayed = multiline.replaceAll("\n", "");
  await editor.fill(multiline);
  for (const keys of [
    ["ControlOrMeta+Home", "ArrowRight", "ArrowUp"],
    ["ControlOrMeta+Home", "ArrowDown"],
    ["ControlOrMeta+End", "ArrowLeft", "ArrowDown"],
    ["ControlOrMeta+A", "ArrowDown"],
    ["ControlOrMeta+A", "ArrowUp"],
  ]) {
    for (const key of keys) await editor.press(key);
    await expect(editor).toHaveText(displayed);
  }
  await move(editor, "ArrowDown", predictions[0]);
  await move(editor, "ArrowUp", displayed);
}, 30_000);

test.each(["new", "session", "untouched preparation"])(
  "%s submission sends the displayed candidate and clears browsing",
  async (kind) => {
    await using fixture = await open({ messages, predictions });
    const { page, editors, addPair } = fixture,
      editor = await start(fixture, kind, editors.last()),
      session = kind === "session",
      candidate = session ? predictions[0] : messages[1],
      submitted: unknown[] = [],
      history = kind === "new" ? [{ assistant: messages[1], user: messages[0] }] : [];
    if (kind === "new") {
      await addPair.click();
      await editors.nth(0).press("ArrowUp");
      await editors.nth(0).press("ArrowUp");
      await editors.nth(1).press("ArrowUp");
      await expect(editors.nth(0)).toHaveText(messages[0]);
      await expect(editors.nth(1)).toHaveText(messages[1]);
    }
    if (kind !== "untouched preparation") await editor.fill(draft);
    await move(editor, session ? "ArrowDown" : "ArrowUp", candidate);
    const endpoint = session ? "**/api/sessions/history/messages" : "**/api/sessions";
    await page.route(endpoint, async (route) => {
      const { value } = await setup.readSubmission(route.request());
      submitted.push(
        session
          ? messageSubmissionSchema.parse(value).content
          : sessionSubmissionSchema.parse(value),
      );
      await route.fulfill({
        json: session ? { content: candidate, inputId: 1 } : setup.createdSession(),
      });
    });
    await editor.press("ControlOrMeta+Enter");
    await expect
      .poll(() => submitted)
      .toMatchObject(session ? [candidate] : [{ history, message: candidate }]);
    await expect(editors.locator(".cm-placeholder")).toBeVisible();
  },
  30_000,
);

test("prediction refresh restores the draft before browsing replacement candidates", async () => {
  const suggestions = { messages, predictions: [...predictions] };
  await using fixture = await open(suggestions);
  const editor = await start(fixture, "session");
  await editor.fill(draft);
  await editor.press("ArrowDown");
  await expect(editor).toHaveText(predictions[0]);
  const replacement = "replacement prediction";
  suggestions.predictions = [replacement];
  await setup.emitState(fixture.page, "session", setup.history);
  await expect(editor).toHaveText(draft);
  await move(editor, "ArrowDown", replacement);
}, 30_000);
