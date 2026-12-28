import { Wrench } from "lucide-react";
import { useTranslation } from "react-i18next";
import { css } from "styled-system/css";

import { toolPartText } from "../../../../domain/conversation/content";
import type { ToolOutputSnapshot } from "../../../../domain/conversation/toolContent";
import { formatToolInput } from "../../../../fileLinks/toolInput";
import type { FilePathMatch } from "../../../../fileLinks/types";
import { formatTokens } from "../../presentation/tokenUnits";
import { canCancelToolCall, type TimelinePart } from "../../timeline";
import { linksInRange } from "../../timeline/build/fileLinks";
import { CopyButton } from "../Chat/messages/CopyButton";
import { ForkButton } from "../Chat/messages/ForkButton";
import { HighlightedCode } from "../HighlightedCode";
import { Frame } from "./Frame";
import { useToolAccessory } from "./ToolAccessory";
const ioGrid = css({
    display: "grid",
    gap: "3",
    gridTemplateColumns: {
      base: "minmax(0, 1fr)",
      xl: "repeat(2, minmax(0, 1fr))",
    },
    minWidth: "0",
    padding: "3",
  }),
  ioPanel = css({
    alignContent: "start",
    display: "grid",
    gap: "2",
    minWidth: "0",
  }),
  panelTitle = css({
    alignItems: "center",
    color: "fg.muted",
    display: "flex",
    fontSize: "metadata",
    gap: "1",
  }),
  tokenCount = css({
    flexGrow: 1,
    fontFamily: "mono",
    minWidth: "0",
    overflowWrap: "anywhere",
    paddingInlineStart: "1",
  }),
  codeBlock = css({
    maxHeight: "toolOutput",
    minHeight: "toolOutputMinimum",
    whiteSpace: "pre-wrap",
    wordBreak: "break-word",
  }),
  outputImage = css({ display: "block", height: "auto", maxWidth: "full" });
export function ToolCall({
  part,
  latest,
  onCancel,
}: {
  part: Extract<TimelinePart, { type: "tool" }>;
  latest: boolean;
  onCancel: (toolCallId: string) => Promise<void>;
}) {
  const { t } = useTranslation("conversation"),
    { batch, call, output, phase } = part,
    cancellable = canCancelToolCall(phase, call.providerExecuted),
    frameAccessory = useToolAccessory({
      callId: call.id,
      cancellable,
      onCancel,
      phase,
    });
  return (
    <Frame
      accessory={frameAccessory}
      expandedInitially={latest}
      icon={Wrench}
      label={t("toolCall", { toolName: call.name })}
      stateKey={`tool:${call.id}:${latest ? "latest" : "settled"}`}
      title={call.name}
      tone="tool"
    >
      <div className={ioGrid}>
        <Panel
          source="input"
          providerExecuted={call.providerExecuted}
          messageId={batch?.messageId}
          tokens={call.inputTokens}
          latest={latest}
          content={formatToolInput(call)}
          fileLinks={call.fileLinks}
          language={call.rawInput === undefined ? "yaml" : "plaintext"}
        />
        {output || phase === "running" ? (
          <Panel
            source="output"
            messageId={batch?.complete ? batch.messageId : undefined}
            tokens={output ? (output.outputTokens ?? 0) : undefined}
            latest={latest}
            content={output?.parts}
            fileLinks={output?.fileLinks}
            language={call.providerExecuted ? "yaml" : undefined}
          />
        ) : null}
      </div>
    </Frame>
  );
}
function Panel({
  content,
  fileLinks,
  language,
  latest,
  messageId,
  source,
  providerExecuted,
  tokens,
}: {
  content?: string | ToolOutputSnapshot["parts"];
  fileLinks?: FilePathMatch[];
  language?: string;
  latest: boolean;
  messageId?: number;
  source: "input" | "output";
  providerExecuted?: boolean;
  tokens?: number;
}) {
  const { t } = useTranslation("conversation"),
    { text, blocks } = panelContent(content, fileLinks);
  return (
    <section className={ioPanel}>
      <div className={panelTitle}>
        <span>{t(source)}</span>
        <span className={tokenCount}>
          {tokens === undefined ? t("tokens.unavailable") : formatTokens(t, tokens)}
        </span>
        <ForkButton source={source} providerExecuted={providerExecuted} messageId={messageId} />
        {text === undefined ? null : <CopyButton value={text} />}
      </div>
      {blocks.map((part) =>
        part.type === "image" ? (
          <img alt="" className={outputImage} key={part.offset} src={part.src} />
        ) : (
          <HighlightedCode
            key={part.offset}
            autoFollow={latest}
            className={codeBlock}
            code={part.text}
            fileLinkMatches={part.fileLinks}
            language={language}
            showCopy={false}
          />
        ),
      )}
    </section>
  );
}
function panelContent(
  content: string | ToolOutputSnapshot["parts"] | undefined,
  fileLinks?: FilePathMatch[],
) {
  if (typeof content === "string" || !content?.length) {
    const text = typeof content === "string" ? content : "";
    return { blocks: [{ fileLinks, offset: 0, text, type: "text" as const }], text };
  }
  let text = "";
  const blocks = content.map((part) => {
    const offset = text.length;
    text += toolPartText(part);
    if (part.type === "image") {
      return { ...part, offset };
    }
    const links = fileLinks && linksInRange(fileLinks, { content: part.text, offset });
    return { ...part, fileLinks: links?.fileLinks, offset };
  });
  return { blocks, text: content.some((part) => part.type === "text") ? text : undefined };
}
