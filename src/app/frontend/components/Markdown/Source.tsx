import { createContext, useMemo } from "react";

import { codeLines, FlowLines } from "../HighlightedCode/lines";
import { useHighlight } from "../HighlightedCode/useHighlight";
import { source, sourceCode } from "./proseLayout";
export const MarkdownSourceContext = createContext(false);
export function MarkdownSource({ content }: { content: string }) {
  const lines = useMemo(() => codeLines(content), [content]),
    highlight = useHighlight(content, "markdown");
  return (
    <pre className={source}>
      <code className={sourceCode}>
        <FlowLines
          appendOnly={highlight !== undefined && content.startsWith(highlight.code)}
          lines={lines}
          highlight={highlight}
        />
      </code>
    </pre>
  );
}
