import type { ComponentProps } from "react";

import type { TimelineMessage } from "../../timeline";
import type { Message } from "../Chat/messages/Message";

export interface MessageSpan {
  first: number;
  last: number;
  split: boolean;
  props: ComponentProps<typeof Message>;
}

export function segmentTranscript(messages: TimelineMessage[]) {
  const rows: MessageSpan[] = [];
  let hasUser = false;
  for (const [index, item] of messages.entries()) {
    const user = item.role === "user",
      split = !user && item.role !== "system" && item.parts.length > 0,
      first = rows.length,
      span = {
        first,
        last: split ? first + item.parts.length - 1 : first,
        props: { canFork: user && hasUser, emphasized: index % 2 === 1, item },
        split,
      };
    hasUser ||= user;
    while (rows.length <= span.last) rows.push(span);
  }
  focusTrailingDetails(rows);
  return rows;
}

function focusTrailingDetails(rows: MessageSpan[]) {
  const found = { reasoning: false, tool: false };
  for (let span = rows.at(-1); span; span = rows[span.first - 1]) {
    const { parts } = span.props.item;
    for (let index = parts.length - 1; index >= 0; index -= 1) {
      const part = parts[index];
      if (!part || part.type === "content") return;
      if (found[part.type]) continue;
      const field = part.type === "reasoning" ? "latestReasoningIndex" : "latestToolIndex";
      span.props[field] = index;
      found[part.type] = true;
      if (found.reasoning && found.tool) return;
    }
  }
}

export function rowKey(item: TimelineMessage, index?: number) {
  if (index === undefined) return item.key;
  const part = item.parts[index];
  return part
    ? `${item.key}:${part.type}:${part.type === "tool" ? part.key : index.toString()}`
    : item.key;
}
