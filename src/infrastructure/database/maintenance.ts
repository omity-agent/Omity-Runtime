import type { Database } from "bun:sqlite";

import { eq } from "drizzle-orm";

import type { SessionDefinition } from "../../domain/session/snapshot";
import { localize } from "../../i18n/server";
import { createSessionRecord, touchSessionRecord } from "./records/session/metadata";
import { notifySessionRemoved } from "./records/transcript/journal";
import { sessions } from "./schema";
import { readTempKey, releaseTempFolder } from "./session/folders";
import { afterCommit, runTransaction, sessionDatabase } from "./sqlite/connection";
export function resetSessionStorage(
  db: Database,
  sessionId: string,
  workspace: string,
  profiles: readonly string[],
  initialDefinition: SessionDefinition,
) {
  runTransaction(db, () => {
    replaceSessionStorage(db, sessionId, workspace, profiles, initialDefinition);
  });
}
function replaceSessionStorage(
  db: Database,
  sessionId: string,
  workspace: string,
  profiles: readonly string[],
  initialDefinition: SessionDefinition,
) {
  const orm = sessionDatabase(db),
    previous = orm
      .select({
        definition: sessions.definition,
        profiles: sessions.profiles,
        revision: sessions.transcriptRevision,
      })
      .from(sessions)
      .where(eq(sessions.id, sessionId))
      .get(),
    tempKey = previous ? readTempKey(db, sessionId) : undefined,
    previousRevision = previous?.revision ?? -1;
  if (!Number.isSafeInteger(previousRevision) || previousRevision >= Number.MAX_SAFE_INTEGER) {
    throw new Error(localize("database:maintenance.transcriptRevisionExhausted", { sessionId }));
  }
  orm.delete(sessions).where(eq(sessions.id, sessionId)).run();
  createSessionRecord(
    db,
    sessionId,
    workspace,
    previous?.profiles ?? profiles,
    previous?.definition ?? initialDefinition,
    "running",
    tempKey,
  );
  if (previous) {
    orm
      .update(sessions)
      .set({ transcriptRevision: previous.revision })
      .where(eq(sessions.id, sessionId))
      .run();
    touchSessionRecord(db, sessionId, 0, true);
  }
}
export function deleteSessionStorage(db: Database, sessionId: string) {
  runTransaction(db, () => {
    const key = readTempKey(db, sessionId);
    sessionDatabase(db).delete(sessions).where(eq(sessions.id, sessionId)).run();
    notifySessionRemoved(db, sessionId);
    afterCommit(db, () => releaseTempFolder(db, key));
  });
}
