import type { Database } from "bun:sqlite";

import { and, eq, type SQL, sql } from "drizzle-orm";

import { messages } from "../../../schema/conversation";
import { activeRuns, inputs, runs } from "../../../schema/execution";
import { sessionDatabase } from "../../../sqlite/connection";

const statements = new WeakMap<Database, ReturnType<typeof prepareWorkQueries>>();
export function pendingInputRows(db: Database, sessionId: string) {
  return queries(db).pending.all({ sessionId });
}
export function nextInputRow(db: Database, sessionId: string) {
  return queries(db).next.get({ sessionId }) ?? null;
}
export function transcriptInputRows(db: Database, sessionId: string) {
  return queries(db).transcript.all({ sessionId });
}
function queries(db: Database) {
  return statements.getOrInsertComputed(db, prepareWorkQueries);
}
function prepareWorkQueries(db: Database) {
  const orm = sessionDatabase(db),
    fields = {
      content: inputs.content,
      id: inputs.id,
      runId: inputs.runId,
      status: sql`CASE WHEN ${inputs.delivery} = 'pending' AND ${inputs.ordinal} > 0 THEN 'pending'
        ELSE ${runs.status} END`.mapWith(runs.status),
      userMessageId: messages.id,
    },
    sessionId = sql.placeholder("sessionId");
  function select(condition: SQL) {
    return orm
      .select(fields)
      .from(runs)
      .innerJoin(inputs, eq(inputs.runId, runs.id))
      .leftJoin(messages, eq(messages.inputId, inputs.id))
      .where(and(eq(runs.sessionId, sessionId), activeRuns(), condition))
      .orderBy(inputs.ordinal);
  }
  return {
    next: select(eq(inputs.ordinal, 0)).prepare(),
    pending: select(eq(inputs.delivery, "pending")).prepare(),
    transcript: orm
      .select({ ...fields, error: runs.error, submissionId: inputs.submissionId })
      .from(inputs)
      .innerJoin(runs, eq(runs.id, inputs.runId))
      .leftJoin(messages, eq(messages.inputId, inputs.id))
      .where(eq(inputs.sessionId, sessionId))
      .orderBy(inputs.id)
      .prepare(),
  };
}
