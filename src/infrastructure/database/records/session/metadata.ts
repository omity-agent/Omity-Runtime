import type { Database } from "bun:sqlite";

import { and, eq, ne, type SQL, sql } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";

import type { Control } from "../../../../domain/session/control";
import {
  emptySessionDefinition,
  type SessionDefinition,
} from "../../../../domain/session/snapshot";
import { sessionConflict, sessionNotFound } from "../../../../failures/rejections";
import { localize } from "../../../../i18n/server";
import { inputs, sessions } from "../../schema";
import { attachFolder } from "../../session/folders";
import { runTransaction, sessionDatabase } from "../../sqlite/connection";
import { appendCheckpoint } from "../transcript/journal";
const statements = new WeakMap<Database, ReturnType<typeof prepareSessionStatements>>();
export function createSessionRecord(
  db: Database,
  sessionId: string,
  workspace: string,
  profiles: readonly string[],
  definition: SessionDefinition = emptySessionDefinition(),
  initialControl: Control = "running",
  tempKey?: string,
) {
  runTransaction(db, () => {
    const now = Math.floor(Date.now() / 1000),
      inserted = sessionDatabase(db)
        .insert(sessions)
        .values({
          control: initialControl,
          createdAt: now,
          definition,
          id: sessionId,
          profiles: [...profiles],
          transcriptRevision: 0,
          updatedAt: now,
          workspace,
        })
        .onConflictDoNothing({ target: sessions.id })
        .returning({ id: sessions.id })
        .all();
    if (inserted.length === 0) {
      throw sessionConflict(sessionId);
    }
    attachFolder(db, sessionId, tempKey);
  });
}
export function hasSessionRecord(db: Database, sessionId: string) {
  return Boolean(queries(db).id.get({ sessionId }));
}
export function requireSessionRecord(db: Database, sessionId: string) {
  if (!hasSessionRecord(db, sessionId)) {
    throw sessionNotFound(sessionId);
  }
}
export function readWorkspaceRecord(db: Database, sessionId: string) {
  return readSessionField(sessionId, queries(db).workspace);
}
export function readProfilesRecord(db: Database, sessionId: string) {
  return readSessionField(sessionId, queries(db).profiles);
}
export function readDefinitionRecord(db: Database, sessionId: string) {
  return readSessionField(sessionId, queries(db).definition);
}
export function touchSessionRecord(
  db: Database,
  sessionId: string,
  position?: number,
  usersChanged = false,
) {
  if (queries(db).touch.run({ sessionId }).changes !== 1) {
    throw sessionNotFound(sessionId);
  }
  appendCheckpoint(db, sessionId, position, usersChanged);
}
export function touchInputSessionRecord(db: Database, inputId: number) {
  const row = sessionDatabase(db)
    .select({ id: inputs.sessionId })
    .from(inputs)
    .where(eq(inputs.id, inputId))
    .get();
  if (!row) {
    throw new Error(localize("database:session.inputTouchFailed", { inputId: inputId.toString() }));
  }
  touchSessionRecord(db, row.id);
}
export function readTranscriptRevisionRecord(db: Database, sessionId: string) {
  const revision = readSessionField(sessionId, queries(db).revision);
  if (!Number.isSafeInteger(revision)) {
    throw new TypeError(
      localize("database:session.revisionInvalid", {
        sessionId,
      }),
    );
  }
  return revision;
}
export function readControlRecord(db: Database, sessionId: string): Control {
  return readSessionField(sessionId, queries(db).control);
}
function readSessionField<Value>(
  sessionId: string,
  query: { get: (params: { sessionId: string }) => { value: Value } | undefined },
) {
  const row = query.get({ sessionId });
  if (!row) {
    throw sessionNotFound(sessionId);
  }
  return row.value;
}
export function writeControlRecord(db: Database, sessionId: string, control: Control) {
  requireSessionRecord(db, sessionId);
  if (reviseSessionRecord(db, sessionId, control, ne(sessions.control, control)) === 1) {
    return true;
  }
  if (readControlRecord(db, sessionId) === control) {
    return false;
  }
  throw new Error(
    localize("database:session.controlRevisionExhausted", {
      sessionId,
    }),
  );
}
export function consumeStepControlRecord(db: Database, sessionId: string) {
  requireSessionRecord(db, sessionId);
  if (reviseSessionRecord(db, sessionId, "pause", eq(sessions.control, "step")) === 1) {
    return true;
  }
  if (readControlRecord(db, sessionId) === "step") {
    throw new Error(
      localize("database:session.stepControlRevisionExhausted", {
        sessionId,
      }),
    );
  }
  return false;
}
export function reviseSessionRecord(
  db: Database,
  sessionId: string,
  control: Control,
  condition?: SQL,
) {
  return runTransaction(db, () => {
    const { changes } = sessionDatabase(db)
      .update(sessions)
      .set({ control, updatedAt: sql`max(${sessions.updatedAt}, unixepoch())` })
      .where(and(eq(sessions.id, sessionId), condition))
      .run();
    if (changes) {
      appendCheckpoint(db, sessionId);
    }
    return changes;
  });
}
function queries(db: Database) {
  return statements.getOrInsertComputed(db, prepareSessionStatements);
}
function prepareSessionStatements(db: Database) {
  const orm = sessionDatabase(db),
    sessionId = sql.placeholder("sessionId"),
    field = <Column extends SQLiteColumn>(column: Column) =>
      orm.select({ value: column }).from(sessions).where(eq(sessions.id, sessionId)).prepare();
  return {
    control: field(sessions.control),
    definition: field(sessions.definition),
    id: field(sessions.id),
    profiles: field(sessions.profiles),
    revision: field(sessions.transcriptRevision),
    touch: orm
      .update(sessions)
      .set({ updatedAt: sql`max(${sessions.updatedAt}, unixepoch())` })
      .where(eq(sessions.id, sessionId))
      .prepare(),
    workspace: field(sessions.workspace),
  };
}
