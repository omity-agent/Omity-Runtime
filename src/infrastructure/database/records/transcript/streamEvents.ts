import type { Database } from "bun:sqlite";

import { and, eq, gt, inArray } from "drizzle-orm";

import type { StreamEvent, StreamEventDraft } from "../../../../domain/execution/streamEvent";
import { activeStreams, fileLinkSets } from "../../schema";
import { sessionDatabase } from "../../sqlite/connection";
import { appendDelta } from "./journal";
export function insertStreamEvent(
  db: Database,
  sessionId: string,
  event: StreamEventDraft,
): StreamEvent {
  const inserted = appendDelta(db, sessionId, event);
  sessionDatabase(db)
    .insert(activeStreams)
    .values({
      callId: indexedCallId(event),
      id: inserted.id,
      inputId: event.inputId,
      kind: event.kind,
      messageId: event.messageId,
      partId: event.partId,
      sessionId,
    })
    .run();
  return inserted;
}
function indexedCallId(event: StreamEventDraft) {
  switch (event.kind) {
    case "tool_call_delta": {
      return event.value.idDelta;
    }
    case "tool_finished": {
      return event.value.callId;
    }
    case "tool_started": {
      return event.value;
    }
    default: {
      return undefined;
    }
  }
}
export function insertUserBoundaryEvent(db: Database, sessionId: string, inputId: number) {
  const existing = sessionDatabase(db)
    .select({ id: activeStreams.id })
    .from(activeStreams)
    .where(
      and(
        eq(activeStreams.sessionId, sessionId),
        eq(activeStreams.inputId, inputId),
        eq(activeStreams.kind, "user_appended"),
      ),
    )
    .get();
  if (existing) {
    return null;
  }
  return insertStreamEvent(db, sessionId, {
    inputId,
    kind: "user_appended",
    messageId: `input:${sessionId}:${inputId.toString()}`,
    partId: "user",
    value: null,
  });
}
export function deleteStreamSegment(db: Database, inputId: number, after: number) {
  const orm = sessionDatabase(db),
    segment = and(eq(activeStreams.inputId, inputId), gt(activeStreams.id, after)),
    owners = orm.select({ ownerId: activeStreams.messageId }).from(activeStreams).where(segment);
  orm
    .delete(fileLinkSets)
    .where(and(eq(fileLinkSets.inputId, inputId), inArray(fileLinkSets.ownerId, owners)))
    .run();
  return orm.delete(activeStreams).where(segment).run().changes;
}
