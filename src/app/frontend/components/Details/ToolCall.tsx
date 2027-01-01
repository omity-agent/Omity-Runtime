import { Wrench } from "lucide-react";
import { useTranslation } from "react-i18next";
import { css, cx } from "styled-system/css";

import { toolPartText } from "../../../../domain/conversation/content";
import type { ToolOutputSnapshot } from "../../../../domain/conversation/toolContent";
import { formatToolInput } from "../../../../domain/tools/toolInput";
import { formatTokens } from "../../presentation/tokenUnits";
import { canCancelToolCall, type TimelinePart } from "../../timeline";
import { CopyButton } from "../Chat/messages/CopyButton";
import { ForkButton } from "../Chat/messages/ForkButton";
import { useFileLinks } from "../FileLink/useFileLinks";
import { HighlightedCode } from "../HighlightedCode";
import { Frame } from "./Frame";
import { OutputImages } from "./OutputImages";
import { useToolAccessory } from "./ToolAccessory";
const ioGrid = css({
    display: "grid",
    gap: "3",
    gridTemplateColumns: "minmax(0, 1fr)",
    minWidth: "0",
    padding: "3",
  }),
  split = css({ xl: { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" } }),
  ioPanel = css({
    alignContent: "start",
    display: "grid",
    gap: "2",
    gridTemplateColumns: "minmax(0, 1fr)",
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
  });
export function ToolCall({
  part,
  latest,
  onCancel,
}: {
  part: Extract<TimelinePart, { type: "tool" }>;
  latest: boolean;
  onCancel?: (toolCallId: string) => Promise<void>;
}) {
  const { t } = useTranslation("conversation"),
    { batch, call, output, phase } = part,
    hasImages = output?.parts.some((item) => item.type === "image"),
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
      <div className={cx(ioGrid, !hasImages && split)}>
        <Panel
          source="input"
          providerExecuted={call.providerExecuted}
          messageId={batch?.messageId}
          tokens={call.inputTokens}
          latest={latest}
          content={formatToolInput(call)}
          streaming={phase === "streaming"}
          language={call.rawInput === undefined ? "yaml" : "plaintext"}
        />
        {output || phase === "running" ? (
          <Panel
            source="output"
            messageId={batch?.complete ? batch.messageId : undefined}
            tokens={output ? (output.outputTokens ?? 0) : undefined}
            latest={latest}
            content={output?.parts}
            language={call.providerExecuted ? "yaml" : undefined}
          />
        ) : null}
      </div>
    </Frame>
  );
}
function Panel({
  content,
  streaming,
  language,
  latest,
  messageId,
  source,
  providerExecuted,
  tokens,
}: {
  content?: string | ToolOutputSnapshot["parts"];
  streaming?: boolean;
  language?: string;
  latest: boolean;
  messageId?: number;
  source: "input" | "output";
  providerExecuted?: boolean;
  tokens?: number;
}) {
  const { t } = useTranslation("conversation"),
    { text, blocks } = panelContent(content);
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
        part.type === "images" ? (
          <OutputImages key={part.offset} images={part.images} />
        ) : (
          <ToolText
            key={part.offset}
            autoFollow={latest}
            className={codeBlock}
            code={part.text}
            streaming={streaming}
            language={language}
            showCopy={false}
          />
        ),
      )}
    </section>
  );
}
function ToolText({
  code,
  streaming,
  ...props
}: React.ComponentProps<typeof HighlightedCode> & { streaming?: boolean }) {
  const matches = useFileLinks(code, streaming);
  return <HighlightedCode {...props} code={code} fileLinkMatches={matches} />;
}
type PanelBlock =
  | { type: "text"; offset: number; text: string }
  | { type: "images"; offset: number; images: { src: string; offset: number }[] };
function panelContent(content: string | ToolOutputSnapshot["parts"] | undefined): {
  blocks: PanelBlock[];
  text?: string;
} {
  if (typeof content === "string" || !content?.length) {
    const text = typeof content === "string" ? content : "";
    return { blocks: [{ offset: 0, text, type: "text" }], text };
  }
  const blocks: PanelBlock[] = [];
  let text = "";
  for (const part of content) {
    const offset = text.length;
    text += toolPartText(part);
    if (part.type === "text") {
      blocks.push({ ...part, offset });
    } else {
      const previous = blocks.at(-1),
        image = { offset, src: part.src };
      if (previous?.type === "images") {
        previous.images.push(image);
      } else {
        blocks.push({ images: [image], offset, type: "images" });
      }
    }
  }
  return { blocks, text: content.some((part) => part.type === "text") ? text : undefined };
}
