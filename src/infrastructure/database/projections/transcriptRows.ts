import type { Database } from "bun:sqlite";

import { and, eq, gte, sql } from "drizzle-orm";

import { streamEventSchema } from "../../../domain/execution/streamEvent";
import { localize } from "../../../i18n/server";
import { activeStreams, forkAnchors, messages, transcriptLog } from "../schema";
import { sessionDatabase } from "../sqlite/connection";
const statements = new WeakMap<Database, ReturnType<typeof prepareTranscriptRows>>();
export function transcriptMessageRows(db: Database, sessionId: string, firstPosition = 0) {
  return queries(db).messages.all({ firstPosition, sessionId });
}
export function transcriptEvents(db: Database, sessionId: string) {
  return queries(db)
    .activeStreams.all({ sessionId })
    .map(({ event }) => {
      const parsed = streamEventSchema.safeParse(event);
      if (!parsed.success) {
        throw new Error(localize("database:transcript.streamEventInvalid"), {
          cause: parsed.error,
        });
      }
      return parsed.data;
    });
}
function queries(db: Database) {
  return statements.getOrInsertComputed(db, prepareTranscriptRows);
}
function prepareTranscriptRows(db: Database) {
  const orm = sessionDatabase(db),
    sessionId = sql.placeholder("sessionId");
  return {
    activeStreams: orm
      .select({ event: transcriptLog.event })
      .from(activeStreams)
      .innerJoin(
        transcriptLog,
        and(
          eq(transcriptLog.sessionId, activeStreams.sessionId),
          eq(transcriptLog.revision, activeStreams.id),
        ),
      )
      .where(eq(activeStreams.sessionId, sessionId))
      .orderBy(activeStreams.id)
      .prepare(),
    messages: orm
      .select({
        batchSize: sql<number | null>`${forkAnchors.end} - ${messages.position}`.mapWith(Number),
        createdAt: messages.createdAt,
        id: messages.id,
        inputId: messages.inputId,
        messageJson: sql<string>`${messages.message}`,
        sourceId: messages.sourceId,
        tokenCount: messages.tokenCount,
      })
      .from(messages)
      .leftJoin(forkAnchors, eq(forkAnchors.messageId, messages.id))
      .where(
        and(
          eq(messages.sessionId, sessionId),
          gte(messages.position, sql.placeholder("firstPosition")),
        ),
      )
      .orderBy(messages.position)
      .prepare(),
  };
}
