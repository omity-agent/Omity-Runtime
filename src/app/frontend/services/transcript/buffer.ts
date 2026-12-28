import type {
  TranscriptResponse,
  TranscriptSnapshot,
} from "../../../../contracts/transcript/records";
import type { FileLinkSet } from "../../../../fileLinks/types";
import { localize } from "../../i18n";
import { buildTimeline, type DisplayEvent, type TimelineMessage } from "../../timeline";
import { linkKey } from "../../timeline/build/fileLinks";
export interface TranscriptData extends TranscriptSnapshot {
  view: TimelineMessage[];
}
export const emptyTranscriptData: TranscriptData = {
  control: "running",
  events: [],
  fileLinks: [],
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
  apply(current?: TranscriptData, response?: TranscriptResponse): TranscriptData | undefined {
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
    const links = accepted.flatMap((event) => event.fileLinkAdditions ?? []),
      updated = {
        ...snapshot,
        events: accepted.length > 0 ? [...snapshot.events, ...accepted] : snapshot.events,
        fileLinks: appendLinks(snapshot.fileLinks, links),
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
function appendLinks(current: FileLinkSet[], additions: FileLinkSet[]) {
  if (additions.length === 0) {
    return current;
  }
  const sets = new Map(current.map((link) => [linkKey(link), link]));
  for (const link of additions) {
    const key = linkKey(link),
      previous = sets.get(key);
    sets.set(key, previous ? { ...link, matches: [...previous.matches, ...link.matches] } : link);
  }
  return [...sets.values()];
}
