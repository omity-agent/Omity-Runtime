import { beforeAll, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { FileLinkProvider } from "../../../../src/app/frontend/components/FileLink/context";
import { MarkdownView } from "../../../../src/app/frontend/components/Markdown";
import { i18nReady } from "../../../../src/app/frontend/i18n";
import { streamTimelineMessages } from "../../../../src/app/frontend/timeline/streamEvents";
import { elementAttributes } from "../elementAttributes";
const linkCases = ["“src/demo(1).ts”", "`src/demo(1).ts`"].map((text) => {
  const path = "src/demo(1).ts",
    content = `前言\r\n前文**${text}**后文`,
    start = content.indexOf(path),
    matches = [{ kind: "file" as const, path, position: { end: start + path.length, start } }];
  return [text, path, content, matches] as const;
});
beforeAll(async () => {
  await i18nReady;
});
test.each(linkCases)(
  "keeps file-link offsets inside emphasized %s after newline normalization",
  async (_text, path, content, matches) => {
    const markup = renderToStaticMarkup(
        <FileLinkProvider sessionId="modifier-boundaries">
          <MarkdownView content={content} fileLinks={matches} />
        </FileLinkProvider>,
      ),
      links = await elementAttributes(markup, "strong button[title]");
    expect(links.map((link) => link["title"])).toEqual([path]);
  },
);
const linkedPath = "src/example.ts",
  linkedContent = `公式 $x^2$ 后查看 ${linkedPath}\n\n| 项目 | 公式 |\n| --- | --- |\n| **值** | $y_1$ |`,
  linkedStart = linkedContent.indexOf(linkedPath),
  formulaLinks = [
    {
      kind: "file" as const,
      path: linkedPath,
      position: { end: linkedStart + linkedPath.length, start: linkedStart },
    },
  ];
test("keeps file-link offsets and GFM formatting alongside formulas", () => {
  const markup = renderToStaticMarkup(
    <FileLinkProvider sessionId="math-rendering">
      <MarkdownView content={linkedContent} fileLinks={formulaLinks} preserveLineBreaks />
    </FileLinkProvider>,
  );
  expect(markup.match(/class="katex"/gu)).toHaveLength(2);
  expect(markup).toContain(`title="${linkedPath}"`);
  expect(markup).toMatch(/<table\b/u);
  expect(markup).toContain("<strong>值</strong>");
});
test("replaying a multipart stream preserves file links in the second Markdown block", async () => {
  const prefix = "First paragraph\n\n",
    text = `See ${linkedPath}`,
    start = prefix.length + text.indexOf(linkedPath),
    position = { end: start + linkedPath.length, start },
    links = [
      {
        matches: [{ kind: "file" as const, path: linkedPath, position }],
        ownerId: "answer",
        surface: "content" as const,
      },
    ],
    events = [prefix, text].map((value, index) => ({
      id: index + 1,
      inputId: 1,
      kind: "assistant_text_delta" as const,
      messageId: "answer",
      partId: String(index),
      value,
    }));
  for (let replay = 0; replay < 2; replay += 1) {
    const part = streamTimelineMessages(events, new Map(), links)[0]?.parts[1];
    if (part?.type !== "content") {
      throw new Error("Missing second content part");
    }
    const markup = renderToStaticMarkup(
      <FileLinkProvider sessionId="replay">
        <MarkdownView content={part.content} fileLinks={part.fileLinks} />
      </FileLinkProvider>,
    );
    expect(await elementAttributes(markup, "button[title]")).toMatchObject([{ title: linkedPath }]);
  }
  expect(links[0]?.matches[0]?.position).toEqual(position);
});
