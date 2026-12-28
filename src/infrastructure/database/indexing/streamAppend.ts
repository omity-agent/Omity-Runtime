import type { Database } from "bun:sqlite";

import type {
  PlainStreamEventDraft,
  StreamEventDraft,
  TextStreamEventDraft,
} from "../../../domain/execution/streamEvent";
import { readWorkspaceRecord } from "../records/session/metadata";
import { writeFileLinkSets } from "../records/transcript/matchedFiles";
import { insertStreamEvent } from "../records/transcript/streamEvents";
import { runTransaction } from "../sqlite/connection";
import type { FileLinkIndexer } from "./surfaceIndexer";
interface StreamTarget {
  db: Database;
  sessionId: string;
}
export function appendFileLinkStream(
  target: StreamTarget & { fileLinks: FileLinkIndexer },
  event: StreamEventDraft,
) {
  if (event.kind === "assistant_text_delta" || event.kind === "assistant_reasoning_delta") {
    return appendIndexedStream(target, event);
  }
  return appendPlainStreams(target, [event])[0]!;
}
export function appendPlainStreams(
  { db, sessionId }: StreamTarget,
  events: readonly PlainStreamEventDraft[],
) {
  if (events.length === 0) {
    return [];
  }
  return runTransaction(db, () => events.map((event) => insertStreamEvent(db, sessionId, event)));
}
async function appendIndexedStream(
  { db, fileLinks, sessionId }: StreamTarget & { fileLinks: FileLinkIndexer },
  event: TextStreamEventDraft,
) {
  const prepared = await fileLinks.prepareDelta({
      delta: event.value,
      inputId: event.inputId,
      ownerId: event.messageId,
      sessionId,
      surface: event.kind === "assistant_text_delta" ? "content" : "reasoning",
      workspace: readWorkspaceRecord(db, sessionId),
    }),
    inserted = runTransaction(db, () => {
      writeFileLinkSets(db, sessionId, prepared.links);
      return insertStreamEvent(
        db,
        sessionId,
        prepared.links.length === 0
          ? event
          : {
              ...event,
              fileLinkAdditions: prepared.links.map(({ ownerId, surface }) => ({
                matches: prepared.appended,
                ownerId,
                surface,
              })),
            },
      );
    });
  prepared.commit();
  return inserted;
}
