import { Database, type SQLQueryBindings } from "bun:sqlite";
import { rmSync } from "node:fs";
import { parse, resolve } from "node:path";

import { DrizzleQueryError } from "drizzle-orm";
import { drizzle, type SQLiteBunDatabase } from "drizzle-orm/bun-sqlite";
import { z } from "zod";

import initialization from "../../../../dist/database/schema.sql" with { type: "text" };
import storage from "../../../../settings/runtime/storage.yaml";
import { localize } from "../../../i18n/server";
const nonnegativeInteger = z.number().int().nonnegative(),
  { deletion, sqlite } = z
    .object({
      deletion: z.object({ maxRetries: nonnegativeInteger, retryDelayMs: nonnegativeInteger }),
      sqlite: z.object({
        busyTimeoutMs: nonnegativeInteger,
        journalSizeLimitBytes: nonnegativeInteger,
        vacuumPages: z.number().int().positive(),
      }),
    })
    .parse(storage),
  busyTimeoutPragma = `PRAGMA busy_timeout = ${sqlite.busyTimeoutMs.toString()}`,
  databases = new WeakMap<Database, SQLiteBunDatabase>(),
  pendingCommits = new WeakMap<Database, (() => void)[]>(),
  transactions = new WeakMap<Database, ReturnType<typeof createTransaction>>();
export function openSessionDatabase(path: string) {
  const db = new Database(path, { create: true, strict: true });
  try {
    configureDatabase(db);
    db.run(initialization);
    return db;
  } catch (error) {
    closeDatabase(db);
    throw error;
  }
}
function configureDatabase(db: Database) {
  db.run(busyTimeoutPragma);
  db.run("PRAGMA auto_vacuum = INCREMENTAL");
  db.run("PRAGMA journal_mode = WAL");
  db.run(`PRAGMA journal_size_limit = ${sqlite.journalSizeLimitBytes.toString()}`);
  db.run("PRAGMA foreign_keys = ON");
}
export function sessionDatabase(db: Database) {
  return databases.getOrInsertComputed(db, (client) => drizzle({ client }));
}
export function closeDatabase(db: Database) {
  db.close(true);
}
export function queryAll<Row>(db: Database, sql: string, ...params: SQLQueryBindings[]) {
  return cachedQuery<Row>(db, sql).all(...params);
}
export function cachedQuery<Row>(db: Database, sql: string) {
  return db.query<Row, SQLQueryBindings[]>(sql);
}
export function afterCommit(db: Database, notify: () => void) {
  const pending = pendingCommits.get(db);
  if (!pending) {
    throw new Error(localize("database:sqlite.transactionRequired"));
  }
  pending.push(notify);
}
export function runTransaction<T>(
  db: Database,
  operation: () => T,
  mode: "deferred" | "immediate" = "deferred",
): T {
  const parent = pendingCommits.get(db),
    pending = parent ?? [],
    mark = pending.length;
  if (!parent) {
    pendingCommits.set(db, pending);
  }
  let result!: T;
  try {
    transactions.getOrInsertComputed(db, createTransaction)[mode](() => {
      result = operation();
    });
  } catch (error) {
    pending.length = mark;
    throw error instanceof DrizzleQueryError && error.cause ? error.cause : error;
  } finally {
    if (!parent) {
      pendingCommits.delete(db);
    }
  }
  if (!parent) {
    for (const notify of pending) {
      notify();
    }
  }
  return result;
}
function createTransaction(db: Database) {
  return db.transaction((operation: () => void) => {
    operation();
  });
}
export function reclaimDatabasePages(db: Database) {
  db.run("PRAGMA busy_timeout = 0");
  try {
    db.run(`PRAGMA incremental_vacuum(${sqlite.vacuumPages.toString()})`);
    db.run("PRAGMA wal_checkpoint(PASSIVE)");
    return true;
  } catch (error) {
    if (isSqliteBusy(error)) {
      return false;
    }
    throw error;
  } finally {
    db.run(busyTimeoutPragma);
  }
}
export function removeDatabaseDirectory(path: string) {
  const target = resolve(path);
  if (target === parse(target).root) {
    throw new Error(localize("database:sqlite.rootDeletionRejected", { path: target }));
  }
  rmSync(target, {
    force: true,
    maxRetries: deletion.maxRetries,
    recursive: true,
    retryDelay: deletion.retryDelayMs,
  });
}
function isSqliteBusy(value: unknown) {
  return (
    typeof value === "object" && value !== null && "code" in value && value.code === "SQLITE_BUSY"
  );
}
