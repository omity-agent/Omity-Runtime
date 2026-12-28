import { memo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { cx } from "styled-system/css";
import { type CustomContainerComponentProps, Virtualizer } from "virtua";

import type { FilePathMatch } from "../../../../contracts/fileLinks";
import { normalizeCodeMatches } from "../../lineBreaks";
import { codeWindow } from "../../presentation/preferences";
import { CopyButton } from "../Chat/messages/CopyButton";
import { useFollowBottom } from "../Transcript/useFollowBottom";
import { block, codeElement, container, copyButton, sourceLine, widthSizer } from "./codeSurface";
import { codeLines, FlowLines, HighlightedLine } from "./lines";
import { useHighlight } from "./useHighlight";
const noFileLinks: FilePathMatch[] = [];
function CodeSurface({ children, ref, style }: CustomContainerComponentProps) {
  return (
    <span className={codeElement()} ref={ref} style={style}>
      {children}
    </span>
  );
}
function HighlightedCodeView({
  autoFollow,
  className,
  code,
  fileLinkMatches = noFileLinks,
  language,
  layout = "contained",
  showCopy = true,
}: {
  autoFollow?: boolean;
  className?: string;
  code: string;
  fileLinkMatches?: FilePathMatch[];
  language?: string;
  layout?: "contained" | "flow";
  showCopy?: boolean;
}) {
  const { t } = useTranslation("conversation"),
    normalized = normalizeCodeMatches(code, fileLinkMatches),
    lines = codeLines(normalized.code, normalized.matches),
    widestLine = lines.reduce(
      (widest, line) => (line.text.length > widest.length ? line.text : widest),
      "",
    ),
    highlight = useHighlight(normalized.code, language),
    appendOnly = highlight !== undefined && normalized.code.startsWith(highlight.code),
    blockRef = useRef<HTMLPreElement>(null),
    { onResize, onScroll } = useFollowBottom({
      enabled: autoFollow,
      ref: blockRef,
    });
  return (
    <div className={container}>
      {showCopy ? <CopyButton className={copyButton} value={code} /> : null}
      <pre
        aria-label={layout === "contained" ? t("codeBlock") : undefined}
        className={cx(block({ layout, showCopy }), className)}
        ref={blockRef}
        onScroll={onScroll}
        role={layout === "contained" ? "region" : undefined}
        tabIndex={layout === "contained" ? 0 : undefined}
      >
        <code className={codeElement({ layout })}>
          {layout === "flow" ? (
            <FlowLines appendOnly={appendOnly} lines={lines} highlight={highlight} />
          ) : (
            <>
              <span aria-hidden className={widthSizer}>
                {widestLine}
              </span>
              <Virtualizer
                as={CodeSurface}
                bufferSize={codeWindow.bufferSize}
                data={lines}
                item="span"
                itemSize={codeWindow.estimatedLineHeight}
                onResize={onResize}
                scrollRef={blockRef}
              >
                {(line, index) => (
                  <span className={sourceLine} key={index}>
                    <HighlightedLine
                      appendOnly={appendOnly}
                      highlight={highlight}
                      line={line}
                      lineIndex={index}
                    />
                  </span>
                )}
              </Virtualizer>
            </>
          )}
        </code>
      </pre>
    </div>
  );
}
export const HighlightedCode = memo(HighlightedCodeView);
