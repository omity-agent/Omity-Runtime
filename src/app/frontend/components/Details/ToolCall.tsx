import { Wrench } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { css } from "styled-system/css";

import { formatToolInput } from "../../../../fileLinks/toolInput";
import type { FilePathMatch } from "../../../../fileLinks/types";
import { canCancelToolCall, type TimelinePart } from "../../../timeline";
import { formatTokens } from "../../presentation/tokenUnits";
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
  imageList = css({ display: "grid", gap: "2" }),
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
    running = phase === "running",
    showOutput = output !== undefined || running,
    showOutputCode = output
      ? output.content.trim().length > 0 || output.images.length === 0
      : showOutput,
    inputCode = formatToolInput(call),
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
          messageId={batch?.messageId}
          tokens={call.inputTokens}
          latest={latest}
          code={inputCode}
          fileLinks={call.fileLinks}
          language={call.rawInput === undefined ? "yaml" : "plaintext"}
        />
        {showOutput ? (
          <Panel
            source="output"
            messageId={batch?.complete ? batch.messageId : undefined}
            tokens={output ? (output.outputTokens ?? 0) : undefined}
            latest={latest}
            code={showOutputCode ? (output?.content ?? "") : undefined}
            fileLinks={output?.fileLinks}
            language={call.providerExecuted ? "yaml" : undefined}
          >
            {output && output.images.length > 0 ? (
              <div className={imageList}>
                {output.images.map((image, index) => (
                  <img
                    alt=""
                    className={outputImage}
                    key={`${image.mimeType}-${index.toString()}`}
                    src={image.src}
                  />
                ))}
              </div>
            ) : null}
          </Panel>
        ) : null}
      </div>
    </Frame>
  );
}

function Panel({
  children,
  code,
  fileLinks,
  language,
  latest,
  messageId,
  source,
  tokens,
}: {
  children?: ReactNode;
  code?: string;
  fileLinks?: FilePathMatch[];
  language?: string;
  latest: boolean;
  messageId?: number;
  source: "input" | "output";
  tokens?: number;
}) {
  const { t } = useTranslation("conversation");
  return (
    <section className={ioPanel}>
      <div className={panelTitle}>
        <span>{t(source)}</span>
        <span className={tokenCount}>
          {tokens === undefined ? t("tokens.unavailable") : formatTokens(t, tokens)}
        </span>
        <ForkButton source={source} messageId={messageId} />
        {code === undefined ? null : <CopyButton value={code} />}
      </div>
      {code === undefined ? null : (
        <HighlightedCode
          autoFollow={latest}
          className={codeBlock}
          code={code}
          fileLinkMatches={fileLinks}
          language={language}
          showCopy={false}
        />
      )}
      {children}
    </section>
  );
}
