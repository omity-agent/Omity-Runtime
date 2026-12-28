import { useMemo } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import { FileLinkProvider } from "../../../../src/app/frontend/components/FileLink/context";
import { HighlightedCode } from "../../../../src/app/frontend/components/HighlightedCode";
import type { HighlightToken } from "../../../../src/app/frontend/components/HighlightedCode/background/tokenization";
import { HighlightedLine } from "../../../../src/app/frontend/components/HighlightedCode/lines";
import { MarkdownView } from "../../../../src/app/frontend/components/Markdown";
import type { FilePathMatch } from "../../../../src/contracts/fileLinks";
interface LinkedFrame {
  code: string;
  tokens?: HighlightToken[];
  language: string;
  matches: FilePathMatch[];
}
declare global {
  interface Window {
    renderMarkdown: (content: string, streaming: boolean) => void;
    renderLinkedFrame: (frame: LinkedFrame) => void;
  }
}
function LinkedRendering({ code, tokens, language, matches }: LinkedFrame) {
  const highlight = useMemo(
      () =>
        tokens === undefined ? undefined : { code, language, lines: [tokens], sourceLines: [code] },
      [code, tokens, language],
    ),
    line = useMemo(() => ({ end: code.length, matches, start: 0, text: code }), [code, matches]);
  return (
    <FileLinkProvider sessionId="linked-punctuation">
      <pre data-controlled-line>
        <HighlightedLine appendOnly highlight={highlight} line={line} lineIndex={0} />
      </pre>
      <div data-streamed-code>
        <HighlightedCode code={code} fileLinkMatches={matches} language={language} layout="flow" />
      </div>
    </FileLinkProvider>
  );
}
const container = document.createElement("div"),
  root = createRoot(container);
container.id = "linked-rendering";
document.body.append(container);
globalThis.window.renderLinkedFrame = ({ code, tokens, language, matches }) => {
  flushSync(() => {
    root.render(
      <LinkedRendering code={code} tokens={tokens} language={language} matches={matches} />,
    );
  });
};

globalThis.window.renderMarkdown = (content, streaming) => {
  flushSync(() =>
    root.render(
      <FileLinkProvider sessionId="visible">
        <MarkdownView content={content} streaming={streaming} />
      </FileLinkProvider>,
    ),
  );
};
