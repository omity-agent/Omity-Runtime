import { expect, test } from "bun:test";

import { expect as browserExpect } from "playwright/test";

import * as setup from "./preparationBrowser";

const open = setup.preparationFixture();
test("retrying a fork after navigation uses its existing branch and edited draft", async () => {
  await using fixture = await open();
  const { page, link, forks, editors: editor } = fixture,
    send = page.getByRole("button", { name: "发送" }),
    branch = { ...setup.history, id: "branch", title: "Branch" },
    text = "A revised question",
    endpoint = "**/api/sessions/branch/messages",
    failed = page.waitForResponse(
      (response) => response.url().endsWith("/branch/messages") && response.status() === 503,
    );
  let created = 0,
    attempts = 0;
  await fixture.transcript("history", {
    messages: [setup.message(1, "user", "First"), setup.message(2, "user", "Second")],
  });
  await page.route("**/api/sessions/history/fork/materialize", (route) => {
    created += 1;
    return route.fulfill({ json: { session: branch, stateId: setup.nextStateId() } });
  });
  await page.route(endpoint, (route) =>
    ++attempts === 1
      ? route.fulfill({
          status: 503,
          json: { error: { code: "UNAVAILABLE", message: "Try again" } },
        })
      : route.fulfill({ json: { inputId: 1, content: text } }),
  );
  await link("History").click();
  await forks.click();
  await browserExpect(editor).toHaveText("Second");
  await editor.fill(text);
  await send.click();
  await failed;
  await browserExpect(editor).toHaveText(text);
  await browserExpect(send).toBeEnabled();
  await link("History").click();
  await forks.click();
  await browserExpect(editor).toHaveText(text);
  await send.click();
  await browserExpect(page).toHaveURL(/#\/sessions\/branch$/u);
  await browserExpect(page.locator("article").getByText(text)).toBeVisible();
  expect({ attempts, created }).toEqual({ attempts: 2, created: 1 });
}, 30_000);
