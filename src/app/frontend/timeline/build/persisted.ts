import { batchLengthAt } from "../../../../contracts/transcript/batchBoundary";
import { groupAssistantMessages } from "../grouping";
import type { DisplayEvent, DisplayMessage, ReasoningTranslation } from "../projection";
import { ToolCallIndex } from "../tool/correlation";
import { toolCallLifecycle } from "../tool/lifecycle";
import { persistedTimelineMessage } from "./message";
const projections = new WeakMap<DisplayMessage[], ReturnType<typeof prepare>>();
export function projectPersistedHistory(
  messages: DisplayMessage[],
  events: DisplayEvent[],
  translations: ReasoningTranslation[],
) {
  return projections.getOrInsertComputed(messages, prepare)(
    events.filter(({ kind }) => kind === "tool_started" || kind === "tool_finished"),
    translations,
  );
}
function prepare(messages: DisplayMessage[]) {
  const outputs = new Map(messages.flatMap((item) => Object.entries(item.toolOutputs ?? {}))),
    calls = new ToolCallIndex(),
    sources = new Set(
      messages.flatMap(({ sourceId }) => (sourceId === undefined ? [] : [sourceId])),
    ),
    inputs = new Set(messages.map(({ inputId }) => inputId)),
    visible = messages.flatMap((message, index) =>
      message.role === "tool"
        ? []
        : [{ complete: batchLengthAt(messages, index) !== undefined, message }],
    );
  for (const message of messages) {
    for (const call of message.toolCalls) {
      calls.add(call);
    }
  }
  let previous: ReturnType<typeof render> | undefined;
  return (events: DisplayEvent[], translations: ReasoningTranslation[]) => {
    if (
      !previous ||
      previous.translations !== translations ||
      previous.events.length !== events.length ||
      events.some((event, index) => event.id !== previous?.events[index]?.id)
    ) {
      previous = render(events, translations);
    }
    return previous;
  };
  function render(events: DisplayEvent[], translations: ReasoningTranslation[]) {
    const lifecycle = toolCallLifecycle(events, outputs),
      history = groupAssistantMessages(
        visible.map(({ message, complete }) =>
          persistedTimelineMessage(message, complete, lifecycle, translations),
        ),
      );
    return { calls, events, history, inputs, lifecycle, sources, translations };
  }
}
