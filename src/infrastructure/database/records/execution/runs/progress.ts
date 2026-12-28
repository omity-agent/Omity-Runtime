import type { Database } from "bun:sqlite";

import { and, eq, exists } from "drizzle-orm";

import { localize } from "../../../../../i18n/server";
import { type RunCursor, runCursorSchema } from "../../../../../runtime/execution/actions";
import { activeRuns, runProgress, runs } from "../../../schema/execution";
import { sessionDatabase } from "../../../sqlite/connection";
import { streamEventCursor } from "../../transcript/streamEvents";

export interface ProgressUpdate {
  runId: number;
  version: number;
  next: RunCursor;
}
export function readProgress(db: Database, runId: number) {
  const row = sessionDatabase(db)
    .select()
    .from(runProgress)
    .where(eq(runProgress.runId, runId))
    .get();
  return row && { ...row, action: runCursorSchema.parse(row.action) };
}
export function saveProgress(
  db: Database,
  sessionId: string,
  { runId, version, next }: ProgressUpdate,
) {
  const orm = sessionDatabase(db),
    owner = orm
      .select({ id: runs.id })
      .from(runs)
      .where(and(eq(runs.id, runId), eq(runs.sessionId, sessionId), activeRuns())),
    values = { action: next, eventCursor: streamEventCursor(db), version: version + 1 };
  if (!Number.isSafeInteger(values.version)) {
    throw new RangeError(localize("database:execution.progressConflict"));
  }
  if (version === 0 && owner.get()) {
    orm
      .insert(runProgress)
      .values({ runId, ...values })
      .run();
    return;
  }
  const result = orm
    .update(runProgress)
    .set(values)
    .where(and(eq(runProgress.runId, runId), eq(runProgress.version, version), exists(owner)))
    .run();
  if (result.changes !== 1) {
    throw new Error(localize("database:execution.progressConflict"));
  }
}
