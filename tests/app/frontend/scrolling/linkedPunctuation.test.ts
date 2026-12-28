import { afterAll, expect, test } from "bun:test";
import { resolve } from "node:path";

import { expect as browserExpect } from "playwright/test";

import { createCodeHighlighter } from "../../../../src/app/frontend/components/HighlightedCode/background/tokenization";
import { fileLinkProbeBody } from "../../../../src/contracts/commands";
import type { FilePathMatch } from "../../../../src/contracts/fileLinks";
import { browserFixture, settleLayout } from "./browserSession";
const session = browserFixture({ entrypoint: resolve(import.meta.dir, "streamingPage.html") }),
  paths = [
    String.raw`crates\protocol\src\archive\measure.rs`,
    String.raw`crates\frontend\build_support\emission.rs`,
    String.raw`crates\frontend\build_support\records.rs`,
    String.raw`crates\frontend\build_support\variants.rs`,
  ],
  command = `command: Get-Content -LiteralPath ${paths.join(", ")} -Raw`,
  highlighter = createCodeHighlighter();
afterAll(() => highlighter.release("linked-punctuation"));
test("linked code preserves punctuation through streaming and syntax retokenization", async () => {
  await using page = await session.open("append");
  const diagnostics: string[] = [];
  page.on("pageerror", (error) => diagnostics.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") {
      diagnostics.push(message.text());
    }
  });
  for (let revision = 0; revision < 12; revision += 1) {
    const code = command + " ".repeat(revision),
      language = revision % 2 === 0 ? "yaml" : "powershell",
      matches: FilePathMatch[] = paths.map((path) => {
        const start = code.indexOf(path);
        return {
          kind: "file",
          path,
          position: { end: start + path.length, start },
        };
      }),
      result = await highlighter.highlight({
        code,
        language,
        streamId: "linked-punctuation",
      });
    for (const tokens of [undefined, result.lines[0]]) {
      await page.evaluate((frame) => globalThis.window.renderLinkedFrame(frame), {
        code,
        language,
        matches,
        tokens,
      });
      await settleLayout(page);
      for (const selector of ["[data-controlled-line]", "[data-streamed-code] code"]) {
        const rendered = page.locator(selector);
        expect(await rendered.textContent()).toBe(code);
        expect(await rendered.locator("button").allTextContents()).toEqual(paths);
      }
    }
  }
  expect(diagnostics).toEqual([]);
}, 30_000);
test("file path underlines follow each syntax fragment's text color", async () => {
  await using page = await session.open("append");
  const path = "src/feature.ts",
    tokens = [
      { style: { color: "var(--colors-syntax-string)" }, text: "src/" },
      { style: { color: "var(--colors-syntax-keyword)" }, text: "feature.ts" },
    ];
  await page.evaluate((frame) => globalThis.window.renderLinkedFrame(frame), {
    code: path,
    language: "plaintext",
    matches: [{ kind: "file" as const, path, position: { end: path.length, start: 0 } }],
    tokens,
  });
  await settleLayout(page);
  const fragments = await page.locator("[data-controlled-line] button").evaluate((button) =>
    [...button.querySelectorAll("span")]
      .filter((element) => element.children.length === 0 && element.textContent)
      .map((element) => {
        const style = getComputedStyle(element);
        return {
          color: style.color,
          decoration: style.textDecorationLine,
          underline: style.textDecorationColor,
        };
      }),
  );
  expect(fragments).toHaveLength(2);
  expect(new Set(fragments.map(({ color }) => color)).size).toBe(2);
  for (const fragment of fragments) {
    expect(fragment.decoration).toContain("underline");
    expect(fragment.underline).toBe(fragment.color);
  }
}, 30_000);
test("link probes follow complete lines, not obsolete or unfinished text", async () => {
  await using page = await session.open("append");
  const release = Promise.withResolvers<void>(),
    requests: string[] = [],
    links = page.locator("#linked-rendering button"),
    render = (content: string, streaming = true) =>
      page.evaluate((args) => globalThis.window.renderMarkdown(args.content, args.streaming), {
        content,
        streaming,
      });
  await page.route("**/file-links/probe", async (route) => {
    const { text } = fileLinkProbeBody.parse(route.request().postDataJSON()),
      path = text.trim();
    requests.push(text);
    if (path === "old.ts") {
      await release.promise;
    }
    await route.fulfill({
      json: [{ kind: "file", path, position: { end: path.length, start: 0 } }],
    });
  });
  try {
    await render("old.ts\n");
    await browserExpect.poll(() => requests.length).toBe(1);
    await render("one.ts\r\ntw");
    await browserExpect(links).toHaveText(["one.ts"]);
  } finally {
    release.resolve();
  }
  await render("one.ts\r\ntwo.ts", false);
  await browserExpect(links).toHaveText(["one.ts", "two.ts"]);
  expect(requests).toEqual(["old.ts\n", "one.ts\r\n", "two.ts"]);
}, 30_000);
