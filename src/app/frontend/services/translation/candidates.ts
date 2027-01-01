import type { TimelineMessage } from "../../timeline";
import type { ReasoningPart } from "./lookup";

interface SettledPrefix {
  end: number;
  last: TimelineMessage;
  latest?: ReasoningPart;
}

export class ReasoningTail {
  private prefix?: SettledPrefix;

  read(messages: readonly TimelineMessage[], tracked: ReadonlyMap<string, unknown>) {
    if (this.prefix && messages[this.prefix.end - 1] !== this.prefix.last) {
      this.prefix = undefined;
    }
    const candidates = new Map<string, ReasoningPart>();
    let latest = this.prefix?.latest,
      streaming = false;
    for (let index = this.prefix?.end ?? 0; index < messages.length; index += 1) {
      const message = messages[index]!;
      for (const part of message.parts) {
        if (part.type !== "reasoning") {
          continue;
        }
        latest = part;
        if (part.streaming) {
          streaming = true;
        }
        if (part.messageId && (part.streaming || tracked.has(part.messageId))) {
          candidates.set(part.messageId, part);
        }
      }
      if (!streaming && message.id >= 0 && index + 1 < messages.length) {
        this.prefix = { end: index + 1, last: message, latest };
      }
    }
    if (latest?.messageId) {
      candidates.set(latest.messageId, latest);
    }
    return candidates;
  }
}
