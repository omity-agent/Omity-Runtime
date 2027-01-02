import type { TranscriptSnapshot } from "../../../contracts/transcript/records";
import type { RunStatus } from "../../../domain/session/control";
import { projectPersistedHistory } from "./build/persisted";
import { syntheticMessage } from "./build/synthetic";
import { joinTimeline } from "./grouping";
import type { DisplayEvent, TimelineMessage } from "./projection";
import { streamTimelineMessages } from "./streamEvents";
export type {
  DisplayEvent,
  TokenUsage,
  TimelineMessage,
  TimelinePart,
  ReasoningTranslation,
  ToolCallPhase,
} from "./projection";
export { canCancelToolCall } from "./projection";
export function buildTimeline({ events, messages, queue }: TranscriptSnapshot): TimelineMessage[] {
  const { calls, history, inputs, lifecycle, sources } = projectPersistedHistory(messages, events),
    pending = new Map<number, TimelineMessage>(),
    active = new Map<number, RunStatus>();
  for (const { id, content, userMessageId, status } of queue) {
    if (content && userMessageId == null && !inputs.has(id)) {
      pending.set(id, {
        ...syntheticMessage("user", content, `queue-${id.toString()}`),
        queuedInputId: id,
      });
    }
    if (userMessageId !== null && (status === "running" || status === "paused"))
      active.set(id, status);
  }
  const tail: TimelineMessage[] = [];
  let stream: DisplayEvent[] = [];
  function flush() {
    if (!stream.length) return;
    tail.push(...streamTimelineMessages(stream, lifecycle, calls, active));
    stream = [];
  }
  for (const event of events) {
    if (event.kind === "user_appended") {
      const user = pending.get(event.inputId);
      if (user) {
        flush();
        tail.push(user);
        pending.delete(event.inputId);
      }
    } else if (
      active.has(event.inputId) &&
      (event.kind === "tool_call_delta" || !sources.has(event.messageId))
    ) {
      stream.push(event);
    }
  }
  flush();
  for (const user of pending.values()) tail.push({ ...user, pending: true });
  return joinTimeline(history, tail);
}
