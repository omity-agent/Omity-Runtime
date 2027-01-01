import { compactStream } from "../../../../contracts/transcript/compactStream";
import type {
  TranscriptResponse,
  TranscriptSnapshot,
} from "../../../../contracts/transcript/records";
import { browserI18n, localize } from "../../i18n";
import { buildTimeline, type DisplayEvent, type TimelineMessage } from "../../timeline";
export interface TranscriptData extends TranscriptSnapshot {
  view: TimelineMessage[];
}
export const emptyTranscriptData: TranscriptData = {
  control: "running",
  events: [],
  messages: [],
  queue: [],
  reasoningTranslations: [],
  transcriptRevision: 0,
  view: [],
};
export class TranscriptBuffer {
  private readonly pending = new Map<number, DisplayEvent>();
  private target = 0;
  receive(event: DisplayEvent) {
    this.pending.set(event.id, event);
    this.expectRevision(event.id);
  }
  expectRevision(revision: number) {
    this.target = Math.max(this.target, revision);
  }
  needsSnapshot(current?: TranscriptData) {
    return !current || current.transcriptRevision < this.target;
  }
  reconcile(current?: TranscriptData, response?: TranscriptResponse): TranscriptData | undefined {
    const snapshot =
      response && (!current || response.transcriptRevision > current.transcriptRevision)
        ? restore(response, current)
        : current;
    if (!snapshot) {
      return undefined;
    }
    const accepted: DisplayEvent[] = [];
    let revision = snapshot.transcriptRevision;
    for (let next = this.pending.get(revision + 1); next; next = this.pending.get(revision + 1)) {
      accepted.push(next);
      revision = next.id;
    }
    if (snapshot === current && accepted.length === 0) {
      this.discardThrough(revision);
      return current;
    }
    const updated = {
        ...snapshot,
        events:
          accepted.length > 0
            ? compactStream(accepted, browserI18n.getFixedT(null, "diagnostics"), snapshot.events)
            : snapshot.events,
        transcriptRevision: revision,
      },
      view = buildTimeline(updated);
    this.discardThrough(revision);
    return { ...updated, view };
  }
  private discardThrough(revision: number) {
    for (const id of this.pending.keys()) {
      if (id <= revision) {
        this.pending.delete(id);
      }
    }
  }
}
function restore({ messageOffset, ...snapshot }: TranscriptResponse, current?: TranscriptData) {
  if (messageOffset === 0) {
    return snapshot;
  }
  if (!current || (messageOffset !== null && messageOffset > current.messages.length)) {
    throw new Error(localize("diagnostics:events.invalidMessageOffset"));
  }
  return {
    ...snapshot,
    messages:
      messageOffset === null
        ? current.messages
        : [...current.messages.slice(0, messageOffset), ...snapshot.messages],
  };
}
