import { useCollapsibleContext } from "@ark-ui/react/collapsible";
import { BrainCircuit } from "lucide-react";
import { createElement } from "react";
import { useTranslation } from "react-i18next";
import { css } from "styled-system/css";

import { normalizeLineBreaks } from "../../lineBreaks";
import { useTranslatedReasoning } from "../../services/translation";
import type { TimelinePart } from "../../timeline";
import { MarkdownInline, MarkdownView } from "../Markdown";
import { Frame } from "./Frame";
const content = css({
    layerStyle: "reasoningText",
    minWidth: "0",
    padding: "3",
  }),
  summary = css({
    display: "flex",
    justifyContent: "flex-end",
    minWidth: "0",
    overflow: "hidden",
  }),
  summaryText = css({
    display: "block",
    flexShrink: 0,
    layerStyle: "reasoningText",
    minWidth: "full",
    whiteSpace: "nowrap",
    width: "max",
  });
export function Reasoning({
  part,
  detailKey,
  latest,
}: {
  detailKey: string;
  latest: boolean;
  part: Extract<TimelinePart, { type: "reasoning" }>;
}) {
  const { t } = useTranslation("conversation"),
    reasoning = useTranslatedReasoning(part),
    title = createElement(ReasoningTitle, { label: t("reasoning"), reasoning });
  return (
    <Frame
      expandedInitially={latest}
      icon={BrainCircuit}
      label={t("reasoning")}
      stateKey={detailKey}
      title={title}
      tone="model"
    >
      <div className={content}>
        <MarkdownView content={reasoning} streaming={part.streaming} preserveLineBreaks />
      </div>
    </Frame>
  );
}
function ReasoningTitle({ label, reasoning }: { label: string; reasoning: string }) {
  const { open } = useCollapsibleContext();
  return open ? (
    label
  ) : (
    <span className={summary}>
      <span className={summaryText}>
        <MarkdownInline content={normalizeLineBreaks(reasoning, " ")} />
      </span>
    </span>
  );
}
