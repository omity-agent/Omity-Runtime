import { expect, test } from "bun:test";

import { expect as browserExpect } from "playwright/test";
import { z } from "zod";

import { i18nReady, localize } from "../../../../src/app/frontend/i18n";
import { sessionSubmissionSchema } from "../../../../src/contracts/composition/submission";
import * as setup from "./preparationBrowser";

const open = setup.preparationFixture();
test("new session restores all edits and pasted file bytes after navigation and reload", async () => {
  await i18nReady;
  await using fixture = await open();
  const { page, workspace, link, editors, addPair } = fixture,
    create = page.getByRole("button", { name: "创建并发送" }),
    newSession = page.getByRole("link", { exact: true, name: "新建会话" }),
    profile = page.getByRole("combobox", { exact: true, name: "Profile" }),
    model = page.getByRole("textbox", { exact: true, name: "模型" }),
    effort = page.getByRole("textbox", { name: localize("preparation:reasoningEffort") }),
    verbosity = page.getByRole("textbox", { name: localize("preparation:verbosity") }),
    toggle = (name: string) => page.getByRole("switch", { exact: true, name }),
    hook = toggle("shared-hook"),
    optional = toggle("optional-hook"),
    server = toggle("shared-server"),
    builtIn = toggle("ask_choices"),
    prompt = toggle("policy.md"),
    skill = toggle("review-draft"),
    assistant = editors.nth(1),
    latest = editors.last(),
    customWorkspace = `${setup.projectPaths[1]}/unsent`;
  await workspace.fill(customWorkspace);
  await model.fill("custom-default");
  await browserExpect(effort).toHaveValue("high");
  await browserExpect(verbosity).toHaveValue("medium");
  await effort.clear();
  await verbosity.fill("short");
  await browserExpect(prompt).toBeChecked();
  await browserExpect(skill).not.toBeChecked();
  for (const option of [prompt, skill, optional]) await option.locator("..").click();
  await profile.selectOption("alternate");
  await browserExpect(model).toHaveValue("alternate-model");
  await browserExpect(effort).toHaveValue("medium");
  await browserExpect(verbosity).toHaveValue("low");
  await model.fill("custom-alternate");
  await effort.fill("extended");
  await verbosity.clear();
  for (const option of [hook, server, builtIn]) await option.locator("..").click();
  await latest.fill("prepared question");
  await latest.evaluate((element) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(["retained file bytes"], "notes.txt", { type: "text/plain" }));
    element.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, clipboardData: transfer }));
  });
  const question = (await latest.textContent())!;
  expect(question).toContain("{{file:");
  await addPair.click();
  await browserExpect(editors.first()).toHaveText(question);
  await browserExpect(latest.locator(".cm-placeholder")).toBeVisible();
  await assistant.fill("prepared answer");
  await latest.fill("latest question");
  await link("Working").click();
  await newSession.click();
  await browserExpect(workspace).toHaveValue(customWorkspace);
  await page.reload({ waitUntil: "networkidle" });
  await browserExpect(workspace).toHaveValue(customWorkspace);
  await browserExpect(profile).toHaveValue("alternate");
  await browserExpect(model).toHaveValue("custom-alternate");
  await browserExpect(effort).toHaveValue("extended");
  await browserExpect(verbosity).toHaveValue("");
  for (const option of [hook, server, skill]) await browserExpect(option).toBeChecked();
  for (const option of [builtIn, prompt]) await browserExpect(option).not.toBeChecked();
  await profile.selectOption("limited");
  await browserExpect(optional).toHaveCount(0);
  await profile.selectOption("alternate");
  await browserExpect(optional).toBeChecked();
  await browserExpect(editors.first()).toHaveText(question);
  await browserExpect(assistant).toHaveText("prepared answer");
  await browserExpect(latest).toHaveText("latest question");
  await profile.selectOption("");
  await browserExpect(model).toHaveValue("custom-default");
  await browserExpect(effort).toHaveValue("");
  await browserExpect(verbosity).toHaveValue("short");
  await profile.selectOption("alternate");
  const submissions: Awaited<ReturnType<typeof setup.readSubmission>>[] = [];
  await page.route("**/api/sessions", async (route) => {
    submissions.push(await setup.readSubmission(route.request()));
    await route.fulfill({
      json: { error: { code: "TEST_UNAVAILABLE", message: "temporarily unavailable" } },
      status: 503,
    });
  });
  await create.click();
  await browserExpect(create).toBeEnabled();
  expect(submissions).toHaveLength(1);
  const { form, value } = submissions[0]!,
    submission = sessionSubmissionSchema.parse(value),
    fileKey = [...form.keys()].find((key) => key.startsWith("file:")),
    file = z.file().parse(form.get(fileKey!));
  expect(submission).toMatchObject({
    builtInOverrides: { choice: false },
    hookOverrides: { "shared-hook": true },
    mcpOverrides: { "shared-server": true },
    message: "latest question",
    model: "custom-alternate",
    profile: "alternate",
    promptSelection: { disabledPrompts: ["policy.md"], enabledSkills: ["review-draft"] },
    reasoningEffort: "extended",
    verbosity: "",
    workspace: customWorkspace,
  });
  expect(submission.history[0]?.assistant).toBe("prepared answer");
  expect(submission.history[0]?.user.replaceAll("\n", "")).toBe(question);
  expect(file.name).toBe("notes.txt");
  expect(await file.text()).toBe("retained file bytes");
  await page.reload({ waitUntil: "networkidle" });
  await browserExpect(editors.first()).toHaveText(question);
  await page.route("**/api/sessions", (route) => route.fulfill({ json: setup.createdSession() }));
  await create.click();
  await browserExpect(page).toHaveURL(/#\/sessions\/history$/u);
  await newSession.click();
  await browserExpect(prompt).not.toBeChecked();
  await browserExpect(skill).not.toBeChecked();
  await browserExpect(effort).toHaveValue("extended");
  await browserExpect(verbosity).toHaveValue("");
}, 30_000);
test("refresh recovers edits before their pending server save finishes", async () => {
  await using fixture = await open();
  const { page, workspace, editors: editor } = fixture,
    path = `${setup.projectPaths[1]}/pending`,
    text = "not saved by the server yet";
  await page.route("**/api/session-preparation", (route) =>
    route.request().method() === "GET" ? route.fallback() : route.abort(),
  );
  await workspace.fill(path);
  await editor.fill(text);
  await page.reload({ waitUntil: "networkidle" });
  await browserExpect(workspace).toHaveValue(path);
  await browserExpect(editor).toHaveText(text);
}, 30_000);
