// eslint-disable-next-line import/no-unassigned-import -- The browser fixture needs the application's global stylesheet.
import "styled-system/styles.css";
import { useLayoutEffect, useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import { HighlightedCode } from "../../../../src/app/frontend/components/HighlightedCode";
import { Transcript } from "../../../../src/app/frontend/components/Transcript";
import { i18nReady } from "../../../../src/app/frontend/i18n";
import type { TimelineMessage, TimelinePart } from "../../../../src/app/frontend/timeline";
import type { ToolOutputSnapshot } from "../../../../src/domain/conversation/toolContent";
declare global {
  interface Window {
    scrolling: { advance: () => void; revision: number };
  }
}
const mode = new URL(location.href).searchParams.get("mode"),
  longLine = "Text that wraps into several measured lines. ".repeat(6),
  sampleImage = (width: number, height: number) => ({
    mimeType: "image/svg+xml",
    src: `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#303030"/></svg>`)}`,
    type: "image" as const,
  }),
  tallImage = sampleImage(600, 3000),
  gallery = [sampleImage(32, 24), tallImage, sampleImage(320, 480)],
  text = (value: string) => ({ text: value, type: "text" as const }),
  history: TimelineMessage[] = Array.from({ length: 30 }, (_, index) => {
    const content = `History ${index.toString()}\n\n${"Some example history. ".repeat(10)}`;
    return {
      content,
      createdAt: index,
      id: index + 1,
      key: `history-${index.toString()}`,
      parts: [{ content, type: "content" }],
      role: index % 2 ? "assistant" : "user",
    };
  });
function toolMessage(
  name: "historical" | "stream",
  tokens: number,
  rawInput: string,
  parts: ToolOutputSnapshot["parts"],
  ...prefix: TimelinePart[]
): TimelineMessage {
  const live = name === "stream",
    id = live ? 100 : 99,
    key = live ? "tool-1" : "historical-tool",
    call = {
      id: key,
      index: 0,
      input: {},
      inputTokens: tokens,
      name,
      providerExecuted: true as const,
      rawInput,
    },
    output = { outputTokens: tokens, parts };
  return {
    content: "",
    createdAt: id,
    id,
    key: live ? "live" : key,
    parts: [...prefix, { call, key, output, phase: live ? "running" : "completed", type: "tool" }],
    role: "assistant",
  };
}
if (mode === "expand") {
  history.push(toolMessage("historical", 1, "{}", [text("Before"), tallImage, text("After")]));
}
function streamFrame(revision: number) {
  const remeasure = mode !== "append" && revision % 7 === 0,
    code = Array.from(
      { length: revision },
      (_, index) => `${index.toString()}: ${index % 5 === 0 && !remeasure ? longLine : "short"}`,
    ).join("\n"),
    parts: ToolOutputSnapshot["parts"] = [text(code)],
    content = "New streaming paragraph. ".repeat(
      mode === "timeline" && remeasure ? 2 : revision * 4,
    );
  if (mode === "images") {
    parts.unshift(sampleImage(2400, 900));
    parts.push(...gallery);
  }
  if (mode === "expand") parts.push(tallImage);
  const live = toolMessage("stream", revision, code, parts, { content, type: "content" });
  return { code, messages: [...history, live] };
}
function StreamingHarness() {
  const [revision, setRevision] = useState(8),
    { code, messages } = useMemo(() => streamFrame(revision), [revision]);
  useLayoutEffect(() => {
    globalThis.window.scrolling = {
      advance: () => flushSync(() => setRevision((current) => current + 1)),
      revision,
    };
  }, [revision]);
  return (
    <>
      <Transcript messages={messages} />
      <div id="isolated">
        <HighlightedCode autoFollow code={code} language="plaintext" />
      </div>
    </>
  );
}
await i18nReady;
const root = document.querySelector("#root");
if (!root) {
  throw new Error("Scrolling fixture root is missing");
}
createRoot(root).render(<StreamingHarness />);
