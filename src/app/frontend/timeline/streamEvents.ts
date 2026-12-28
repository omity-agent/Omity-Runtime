import type { DisplayEvent, ReasoningTranslation, TimelineMessage } from "./projection";
import {
  createStreamPart,
  mergeStreamPart,
  projectStreamMessage,
  type StreamMessage,
} from "./stream/message";
import { reconcileToolStreams } from "./tool/correlation";
import type { ToolStates } from "./tool/lifecycle";
export function streamTimelineMessages(
  events: DisplayEvent[],
  lifecycle: ToolStates,
  reasoningTranslations: ReasoningTranslation[] = [],
): TimelineMessage[] {
  const messages = new Map<string, StreamMessage>();
  for (const event of events) {
    if (isPartEvent(event)) {
      const message = messages.getOrInsertComputed(event.messageId, (messageId): StreamMessage => ({
          firstEventId: event.id,
          messageId,
          parts: new Map(),
        })),
        part = message.parts.get(event.partId);
      if (part) {
        mergeStreamPart(part, event);
      } else {
        message.parts.set(event.partId, createStreamPart(event));
      }
    }
  }
  reconcileToolStreams(messages, events);
  return [...messages.values()].map((message) =>
    projectStreamMessage(message, lifecycle, reasoningTranslations),
  );
}
function isPartEvent(
  event: DisplayEvent,
): event is Exclude<DisplayEvent, { kind: "tool_finished" | "tool_started" | "user_appended" }> {
  return (
    event.kind !== "tool_finished" &&
    event.kind !== "tool_started" &&
    event.kind !== "user_appended"
  );
}
