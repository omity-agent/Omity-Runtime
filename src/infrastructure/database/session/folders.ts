import type { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";

import { and, eq, isNull, notExists, or, sql } from "drizzle-orm";

import { claimShortId, createShortId } from "../../../domain/session/shortId";
import { sessionNotFound } from "../../../failures/rejections";
import { hasErrorCode } from "../../../failures/thrownValues";
import {
  checkTempParent,
  ensureTempDirectory,
  tempDirectory,
} from "../../configuration/storagePaths";
import { folderReferences, temporaryFolders } from "../schema";
import { removeDatabaseDirectory, runTransaction, sessionDatabase } from "../sqlite/connection";
export function readTempKey(db: Database, sessionId: string) {
  const row = sessionDatabase(db)
    .select({ path: folderReferences.path })
    .from(folderReferences)
    .where(eq(folderReferences.sessionId, sessionId))
    .get();
  if (!row) {
    throw sessionNotFound(sessionId);
  }
  return row.path;
}
export function attachFolder(db: Database, sessionId: string, key?: string) {
  const orm = sessionDatabase(db),
    path = key ?? createShortId();
  if (key === undefined) {
    orm.insert(temporaryFolders).values({ path }).run();
  }
  orm.insert(folderReferences).values({ path, sessionId }).run();
}
export function reserveTempFolder(db: Database, parent?: string) {
  const orm = sessionDatabase(db);
  ensureTempDirectory(parent);
  const id = claimShortId((candidate) => {
    const path = parent ? `${parent}/${candidate}` : candidate;
    if (!orm.insert(temporaryFolders).values({ path }).onConflictDoNothing().run().changes) {
      return false;
    }
    try {
      mkdirSync(tempDirectory(path));
      return true;
    } catch (error) {
      orm.delete(temporaryFolders).where(eq(temporaryFolders.path, path)).run();
      if (hasErrorCode(error, "EEXIST")) {
        return false;
      }
      throw error;
    }
  });
  return parent ? `${parent}/${id}` : id;
}
export function referencedFolders(db: Database, key: string) {
  const { path } = folderReferences;
  return sessionDatabase(db)
    .selectDistinct({ path })
    .from(folderReferences)
    .where(or(eq(path, key), sql`${path} glob ${`${key}/*`}`));
}
export function releaseTempFolder(db: Database, key: string) {
  const orm = sessionDatabase(db),
    parent = runTransaction(
      db,
      () => {
        const released = orm
          .delete(temporaryFolders)
          .where(and(eq(temporaryFolders.path, key), notExists(referencedFolders(db, key))))
          .run();
        if (!released.changes) {
          return undefined;
        }
        const ancestor = checkTempParent(key);
        removeDatabaseDirectory(tempDirectory(key));
        return ancestor;
      },
      "immediate",
    );
  if (parent) {
    releaseTempFolder(db, parent);
  }
}
export function reclaimOrphanFolders(db: Database) {
  const { path } = temporaryFolders,
    unused = sessionDatabase(db)
      .select({ path })
      .from(temporaryFolders)
      .leftJoin(folderReferences, eq(folderReferences.path, path))
      .where(isNull(folderReferences.sessionId))
      .all();
  for (const folder of unused) {
    releaseTempFolder(db, folder.path);
  }
}
