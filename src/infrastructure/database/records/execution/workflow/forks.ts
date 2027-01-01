import type { Database } from "bun:sqlite";

import { and, desc, eq, lt, sql } from "drizzle-orm";

import { inputMessageId } from "../../../../../domain/conversation/messages";
import { runCursorSchema } from "../../../../../domain/execution/cursor";
import {
  type BranchContinuation,
  collectOutcomes,
} from "../../../../../domain/execution/workflow/anchors";
import { DomainError } from "../../../../../failures/domain";
import { localize } from "../../../../../i18n/server";
import { childTurns, inputs, messages } from "../../../schema";
import { cachedQuery, sessionDatabase } from "../../../sqlite/connection";
import { touchSessionRecord } from "../../session/metadata";
import { enqueueInputRecord } from "../queue/admission";
import { createRunRecord } from "../runs/mutations";
import { saveProgress } from "../runs/progress";

export function childPrefix(db: Database, sessionId: string, end: number, parentId: string) {
  const children = sessionDatabase(db)
    .select({ point: childTurns.point, callId: childTurns.callId })
    .from(childTurns)
    .innerJoin(messages, eq(messages.id, childTurns.messageId))
    .where(and(eq(messages.sessionId, sessionId), lt(messages.position, end)))
    .orderBy(messages.position)
    .all();
  return new Map(
    children.map(({ point, callId }) => [point.logicalId, { ...point, callId, parentId }]),
  );
}

export function seedBranch(
  db: Database,
  source: string,
  target: string,
  end: number,
  continuation?: BranchContinuation,
) {
  const { next, pending = [] } = continuation ?? {},
    orm = sessionDatabase(db),
    lastUser = orm
      .select({
        id: messages.id,
        content: sql<string>`json_extract(${messages.message},'$.content')`,
      })
      .from(messages)
      .where(
        and(
          eq(messages.sessionId, source),
          lt(messages.position, end),
          sql`json_extract(${messages.message},'$.role')='user'`,
        ),
      )
      .orderBy(desc(messages.position))
      .get();
  if (!lastUser && pending.length === 0) {
    throw new DomainError("FORK_POINT_INVALID", localize("application:fork.userInputMissing"));
  }
  const runId = createRunRecord(db, target, next ? "paused" : "done"),
    inputId = lastUser
      ? orm
          .insert(inputs)
          .values({
            content: lastUser.content,
            delivery: "consumed",
            ordinal: 0,
            runId,
            sessionId: target,
          })
          .returning({ id: inputs.id })
          .get().id
      : null;
  for (const content of pending) {
    enqueueInputRecord(db, target, content);
  }
  const copied = cachedQuery(
    db,
    `INSERT INTO messages
      (session_id,position,source_id,input_id,message_json,created_at,token_count)
    SELECT ?,position,CASE WHEN id=? THEN ? ELSE source_id END,
      CASE WHEN id=? THEN ? END,message_json,created_at,token_count
    FROM messages WHERE session_id=? AND position<? ORDER BY position`,
  ).run(
    target,
    lastUser?.id ?? null,
    inputId === null ? null : inputMessageId(target, inputId),
    lastUser?.id ?? null,
    inputId,
    source,
    end,
  );
  if (copied.changes !== end)
    throw new DomainError("FORK_POINT_INVALID", localize("application:fork.batchIncomplete"));
  cachedQuery(
    db,
    `INSERT INTO fork_anchors(message_id,before_json,after_json,end,usage_json,hosted_complete)
    SELECT dest.id,a.before_json,CASE WHEN a.end<=? THEN a.after_json END,
      CASE WHEN a.end<=? THEN a.end END,a.usage_json,a.hosted_complete
    FROM messages src JOIN fork_anchors a ON a.message_id=src.id
    JOIN messages dest ON dest.session_id=? AND dest.position=src.position
    WHERE src.session_id=?`,
  ).run(end, end, target, source);
  cachedQuery(
    db,
    `INSERT INTO child_turns(message_id,call_id,point_json)
    SELECT dest.id,c.call_id,c.point_json FROM messages src JOIN child_turns c ON c.message_id=src.id
    JOIN messages dest ON dest.session_id=? AND dest.position=src.position
    WHERE src.session_id=?`,
  ).run(target, source);
  const needed = new Set<string>(),
    anchors = cachedQuery<{ before_json: string | null; after_json: string | null }>(
      db,
      `
      SELECT a.before_json,a.after_json FROM messages m JOIN fork_anchors a ON m.id=a.message_id
      WHERE m.session_id=?
    `,
    );
  for (const row of anchors.iterate(target)) {
    for (const payload of [row.before_json, row.after_json]) {
      if (payload !== null)
        collectOutcomes(needed, runCursorSchema.parse(JSON.parse(payload) as unknown));
    }
  }
  if (next) collectOutcomes(needed, next);
  if (needed.size) {
    const result = cachedQuery(
      db,
      `
      INSERT INTO step_outcomes(session_id,id,value_json)
      SELECT ?,id,value_json FROM step_outcomes WHERE session_id=? AND id IN (SELECT value FROM json_each(?))
    `,
    ).run(target, source, JSON.stringify([...needed]));
    if (result.changes !== needed.size)
      throw new DomainError("FORK_POINT_INVALID", localize("application:fork.batchIncomplete"));
  }
  touchSessionRecord(db, target, 0);
  if (next) {
    saveProgress(db, { sessionId: target, runId, version: 0 }, next, "paused");
  } else {
    const turns = cachedQuery(
      db,
      `INSERT INTO run_replies(run_id,end,reply)
      SELECT ?,t.end,t.reply FROM run_replies t JOIN runs r ON r.id=t.run_id
      WHERE r.session_id=? AND t.end<=?`,
    ).run(runId, source, end);
    if (!turns.changes) throw new Error(localize("runtime:run.finalTextMissing"));
  }
}
