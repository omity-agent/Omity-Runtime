import { expect, test } from "bun:test";

import { expect as browserExpect } from "playwright/test";

import { browserFixture } from "../scrolling/browserSession";
import {
  emptyTranscript,
  fixtureSessions,
  message,
  nextStateId,
  openPreparation,
} from "./preparationBrowser";

const browser = browserFixture();

test("retrying a fork after navigation uses its existing branch and edited draft", async () => {
  const { page: opened, errors } = await openPreparation(browser);
  await using page = opened;
  const history = page
      .getByRole("region", { name: "项目会话" })
      .getByRole("link", { name: "History" }),
    fork = page.getByRole("button", { exact: true, name: "Fork" }),
    editor = page.locator(".cm-content"),
    send = page.getByRole("button", { name: "发送" }),
    branch = { ...fixtureSessions[1]!, id: "branch", title: "Branch" },
    text = "A revised question",
    endpoint = "**/api/sessions/branch/messages",
    failed = page.waitForResponse(
      (response) => response.url().endsWith("/branch/messages") && response.status() === 503,
    );
  let created = 0,
    attempts = 0;
  await page.route("**/api/sessions/history/transcript", (route) =>
    route.fulfill({
      json: {
        ...emptyTranscript,
        messages: [message(1, "user", "First"), message(2, "user", "Second")],
      },
    }),
  );
  await page.route("**/api/sessions/history/fork/materialize", (route) => {
    created += 1;
    return route.fulfill({ json: { session: branch, stateId: nextStateId() } });
  });
  await page.route(endpoint, (route) =>
    ++attempts === 1
      ? route.fulfill({
          status: 503,
          json: { error: { code: "UNAVAILABLE", message: "Try again" } },
        })
      : route.fulfill({ json: { inputId: 1, content: text } }),
  );
  await history.click();
  await fork.click();
  await browserExpect(editor).toHaveText("Second");
  await editor.fill(text);
  await send.click();
  await failed;
  await browserExpect(editor).toHaveText(text);
  await browserExpect(send).toBeEnabled();
  await history.click();
  await fork.click();
  await browserExpect(editor).toHaveText(text);
  await send.click();
  await browserExpect(page).toHaveURL(/#\/sessions\/branch$/u);
  await browserExpect(page.locator("article").getByText(text)).toBeVisible();
  expect({ attempts, created, errors }).toEqual({ attempts: 2, created: 1, errors: [] });
}, 30_000);
