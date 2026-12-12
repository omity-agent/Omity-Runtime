import { Fragment, memo, useMemo } from "react";

import type { FilePathMatch } from "../../../../fileLinks/types";
import { HighlightedText } from "../FileLink/HighlightedText";
import type { HighlightedCodeResult } from "./background/dispatch";
interface CodeLine {
  end: number;
  matches: FilePathMatch[];
  start: number;
  text: string;
}
function HighlightedLineView({
  appendOnly,
  highlight,
  line,
  lineIndex,
}: {
  appendOnly: boolean;
  highlight?: HighlightedCodeResult;
  line: CodeLine;
  lineIndex: number;
}) {
  const tokens = useMemo(
    () => lineTokens(line.text, highlight, lineIndex, appendOnly) ?? [{ text: line.text }],
    [line.text, highlight, lineIndex, appendOnly],
  );
  return <HighlightedText matches={line.matches} tokens={tokens} />;
}
function lineTokens(
  text: string,
  highlight: HighlightedCodeResult | undefined,
  index: number,
  appendOnly: boolean,
) {
  const source = highlight?.sourceLines[index],
    tokens = highlight?.lines[index];
  if (!tokens || source === undefined) {
    return undefined;
  }
  if (source === text) {
    return tokens;
  }
  return appendOnly && text.startsWith(source)
    ? [...tokens, { text: text.slice(source.length) }]
    : undefined;
}
export const HighlightedLine = memo(HighlightedLineView);
export function FlowLines({
  lines,
  highlight,
  appendOnly,
}: {
  lines: CodeLine[];
  highlight?: HighlightedCodeResult;
  appendOnly: boolean;
}) {
  return lines.map((line, index) => (
    <Fragment key={line.start}>
      <HighlightedLine
        appendOnly={appendOnly}
        highlight={highlight}
        line={line}
        lineIndex={index}
      />
      {index < lines.length - 1 ? "\n" : null}
    </Fragment>
  ));
}
export function codeLines(code: string, matches: FilePathMatch[] = []) {
  const ordered = matches.toSorted((left, right) => left.position.start - right.position.start);
  let cursor = 0,
    start = 0;
  return code.split("\n").map((text) => {
    const end = start + text.length,
      line: CodeLine = { end, matches: [], start, text };
    while (cursor < ordered.length && ordered[cursor]!.position.start <= end) {
      const match = ordered[cursor++]!;
      if (match.position.start >= start && match.position.end <= end) {
        line.matches.push({
          ...match,
          position: { end: match.position.end - start, start: match.position.start - start },
        });
      }
    }
    start = end + 1;
    return line;
  });
}
