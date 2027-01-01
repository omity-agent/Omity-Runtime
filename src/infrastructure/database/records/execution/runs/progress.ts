import type { Database } from "bun:sqlite";

import { and, eq, exists } from "drizzle-orm";

import { type RunCursor, runCursorSchema } from "../../../../../domain/execution/cursor";
import type { WorkflowKey } from "../../../../../domain/execution/workflow/steps";
import { localize } from "../../../../../i18n/server";
import { runProgress, runs } from "../../../schema/execution";
import { sessionDatabase } from "../../../sqlite/connection";
import { readTranscriptRevisionRecord } from "../../session/metadata";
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
  { sessionId, runId, version }: WorkflowKey,
  next: RunCursor,
  status: "running" | "paused",
) {
  const orm = sessionDatabase(db),
    owner = orm
      .select({ id: runs.id })
      .from(runs)
      .where(and(eq(runs.id, runId), eq(runs.sessionId, sessionId), eq(runs.status, status))),
    values = {
      action: next,
      transcriptRevision: readTranscriptRevisionRecord(db, sessionId),
      version: version + 1,
    };
  if (!Number.isSafeInteger(values.version)) {
    throw new RangeError(localize("database:execution.progressConflict"));
  }
  if (version === 0 && owner.get()) {
    orm
      .insert(runProgress)
      .values({ runId, ...values })
      .run();
    return values.version;
  }
  const result = orm
    .update(runProgress)
    .set(values)
    .where(and(eq(runProgress.runId, runId), eq(runProgress.version, version), exists(owner)))
    .run();
  if (result.changes !== 1) {
    throw new Error(localize("database:execution.progressConflict"));
  }
  return values.version;
}
