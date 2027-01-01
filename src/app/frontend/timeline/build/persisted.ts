import { allContent } from "../contentSelection";
import { groupAssistantMessages } from "../grouping";
import type { DisplayEvent, DisplayMessage, TimelineMessage, TimelinePart } from "../projection";
import { ToolCallIndex } from "../tool/correlation";
import { toolCallLifecycle, toolTimelinePart } from "../tool/lifecycle";

const projections = new WeakMap<DisplayMessage[], ReturnType<typeof prepare>>();
export function projectPersistedHistory(messages: DisplayMessage[], events: DisplayEvent[] = []) {
  return projections.getOrInsertComputed(
    messages,
    prepare,
  )(events.filter(({ kind }) => kind === "tool_started" || kind === "tool_finished"));
}

function prepare(messages: DisplayMessage[]) {
  const calls = new ToolCallIndex(),
    sources = new Set<string>(),
    inputs = new Set<number>(),
    outputs = new Map(messages.flatMap((row) => Object.entries(row.toolOutputs ?? {}))),
    visible = messages.filter((row) => row.role !== "tool");
  for (const row of messages) {
    if (row.sourceId) sources.add(row.sourceId);
    if (row.inputId !== null) inputs.add(row.inputId);
    if (typeof row.content !== "string") {
      for (const part of row.content) if (part.type === "tool") calls.add(part.call);
    }
  }
  let previous: ReturnType<typeof render> | undefined;
  return (events: DisplayEvent[]) => {
    if (
      !previous ||
      events.length !== previous.events.length ||
      events.some((event, i) => event !== previous?.events[i])
    )
      previous = render(events);
    return previous;
  };
  function render(events: DisplayEvent[]) {
    const lifecycle = toolCallLifecycle(events, outputs),
      history = groupAssistantMessages(
        visible.map((row): TimelineMessage => {
          const { id, createdAt, role, usage } = row,
            parts: TimelinePart[] =
              typeof row.content === "string"
                ? row.content.trim()
                  ? [{ type: "content", content: row.content }]
                  : []
                : row.content.map((part) =>
                    part.type === "tool"
                      ? toolTimelinePart(part.call, part.key, "pending", lifecycle, part.batch)
                      : part,
                  );
          return {
            key: `message-${id.toString()}`,
            id,
            createdAt,
            role,
            parts,
            usage,
            content: typeof row.content === "string" ? row.content : allContent(parts),
            copyContent: row.role === "assistant" ? row.copyContent : undefined,
          };
        }),
      );
    return { calls, events, history, inputs, lifecycle, sources };
  }
}
