import type { Database } from "bun:sqlite";

import { and, eq, gt, isNotNull, min } from "drizzle-orm";
import { z } from "zod";

import transcript from "#settings/runtime/transcript.yaml";

import {
  type StreamEvent,
  type StreamEventDraft,
  streamEventSchema,
} from "../../../../domain/execution/streamEvent";
import { localize } from "../../../../i18n/server";
import { transcriptLog } from "../../schema";
import { afterCommit, cachedQuery, sessionDatabase } from "../../sqlite/connection";
const { replayLimit } = z.object({ replayLimit: z.number().int().positive() }).parse(transcript);
interface TranscriptObserver {
  stream?: (sessionId: string, event: StreamEvent) => void;
  checkpoint?: (sessionId: string, revision: number, position?: number) => void;
  removed?: (sessionId: string) => void;
  userMessages?: (sessionId: string) => void;
}
const observers = new WeakMap<Database, Set<TranscriptObserver>>();
export function observeTranscript(db: Database, observer: TranscriptObserver) {
  const listeners = observers.getOrInsertComputed(db, () => new Set<TranscriptObserver>());
  listeners.add(observer);
  return {
    [Symbol.dispose]() {
      listeners.delete(observer);
    },
  };
}
export function notifySessionRemoved(db: Database, sessionId: string) {
  afterCommit(db, () => {
    for (const observer of observers.get(db) ?? []) {
      observer.removed?.(sessionId);
    }
  });
}
export function appendCheckpoint(
  db: Database,
  sessionId: string,
  position?: number,
  usersChanged = false,
) {
  const revision = advance(db, sessionId);
  append(db, sessionId, revision, null, position ?? null);
  const listeners = observers.get(db);
  if (listeners?.size) {
    afterCommit(db, () => {
      for (const observer of listeners) {
        observer.checkpoint?.(sessionId, revision, position);
        if (usersChanged) {
          observer.userMessages?.(sessionId);
        }
      }
    });
  }
}
export function appendDelta(db: Database, sessionId: string, draft: StreamEventDraft): StreamEvent {
  const id = advance(db, sessionId),
    event = { ...draft, id };
  append(db, sessionId, id, event, null);
  const listeners = observers.get(db);
  if (listeners?.size) {
    afterCommit(db, () => {
      for (const observer of listeners) {
        observer.stream?.(sessionId, event);
      }
    });
  }
  return event;
}
function advance(db: Database, sessionId: string) {
  if (!db.inTransaction) {
    throw new Error(localize("database:sqlite.transactionRequired"));
  }
  const row = cachedQuery<{ revision: number }>(
    db,
    `UPDATE sessions SET transcript_revision = transcript_revision + 1
     WHERE id = ? AND transcript_revision < ? RETURNING transcript_revision AS revision`,
  ).get(sessionId, Number.MAX_SAFE_INTEGER);
  if (!row) {
    throw new Error(localize("database:session.touchRevisionExhausted", { sessionId }));
  }
  return row.revision;
}
function append(
  db: Database,
  sessionId: string,
  revision: number,
  event: StreamEvent | null,
  position: number | null,
) {
  cachedQuery(
    db,
    `INSERT INTO transcript_log (session_id, revision, event_json, position)
    VALUES (?, ?, ?, ?)`,
  ).run(sessionId, revision, event && JSON.stringify(event), position);
}
export function firstChangedPosition(
  db: Database,
  sessionId: string,
  base: number | undefined,
  head: number,
) {
  if (base === head) {
    return null;
  }
  if (base === undefined || base > head) {
    return 0;
  }
  return sessionDatabase(db)
    .select({ position: min(transcriptLog.position) })
    .from(transcriptLog)
    .where(
      and(
        eq(transcriptLog.sessionId, sessionId),
        gt(transcriptLog.revision, base),
        isNotNull(transcriptLog.position),
      ),
    )
    .get()!.position;
}
export function replayDeltas(db: Database, sessionId: string, base: number, head: number) {
  if (base >= head || head - base > replayLimit) {
    return [];
  }
  const checkpoint = cachedQuery(
    db,
    `SELECT 1 FROM transcript_log
    WHERE session_id = ? AND revision > ? AND event_json IS NULL LIMIT 1`,
  ).get(sessionId, base);
  if (checkpoint) {
    return [];
  }
  const rows = sessionDatabase(db)
    .select({ event: transcriptLog.event })
    .from(transcriptLog)
    .where(and(eq(transcriptLog.sessionId, sessionId), gt(transcriptLog.revision, base)))
    .orderBy(transcriptLog.revision)
    .all();
  if (rows.length !== head - base) {
    return [];
  }
  return rows.map(({ event }) => streamEventSchema.parse(event));
}
