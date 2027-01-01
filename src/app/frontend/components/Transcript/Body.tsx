import { memo } from "react";

import type { TimelineMessage, TimelinePart } from "../../timeline";
import { Reasoning } from "../Details/Reasoning";
import { ToolCall } from "../Details/ToolCall";
import { MarkdownView } from "../Markdown";

const Content = memo(MarkdownView),
  ReasoningDetail = memo(Reasoning),
  ToolDetail = memo(ToolCall);

export function Body({
  item,
  latestReasoningIndex,
  latestToolIndex,
  onCancelTool,
  partIndex,
}: {
  item: TimelineMessage;
  latestReasoningIndex?: number;
  latestToolIndex?: number;
  onCancelTool?: (toolCallId: string) => Promise<void>;
  partIndex?: number;
}) {
  function renderPart(part: TimelinePart, index: number) {
    if (part.type === "content") {
      return (
        <Content
          content={part.content}
          streaming={part.streaming}
          key={`content-${index.toString()}`}
          preserveLineBreaks={item.role === "user" || item.role === "system"}
        />
      );
    }
    const latest = index === (part.type === "reasoning" ? latestReasoningIndex : latestToolIndex),
      state = latest ? "latest" : "settled";
    if (part.type === "reasoning") {
      const key = `${item.key}:reasoning:${index.toString()}:${state}`;
      return <ReasoningDetail detailKey={key} key={key} latest={latest} part={part} />;
    }
    return (
      <ToolDetail
        key={`${part.key}-${state}`}
        latest={latest}
        part={part}
        onCancel={onCancelTool}
      />
    );
  }
  if (partIndex === undefined) return item.parts.map(renderPart);
  const part = item.parts[partIndex];
  return part ? renderPart(part, partIndex) : null;
}
