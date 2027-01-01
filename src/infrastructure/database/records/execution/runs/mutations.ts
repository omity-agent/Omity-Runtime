import type { Database } from "bun:sqlite";

import { eq, inArray } from "drizzle-orm";

import type { RunStatus } from "../../../../../domain/session/control";
import { localize } from "../../../../../i18n/server";
import { activeStreams, runProgress } from "../../../schema";
import { inputs, runs } from "../../../schema/execution";
import { sessionDatabase } from "../../../sqlite/connection";
import { carryPendingInputs } from "./continuation";
export function createRunRecord(
  db: Database,
  sessionId: string,
  status: Exclude<RunStatus, "running"> = "pending",
) {
  return sessionDatabase(db)
    .insert(runs)
    .values({ sessionId, status })
    .returning({ id: runs.id })
    .get().id;
}
export function runStatusRecord(db: Database, runId: number) {
  const run = sessionDatabase(db)
    .select({ status: runs.status })
    .from(runs)
    .where(eq(runs.id, runId))
    .get();
  if (!run) {
    throw new Error(
      localize("database:execution.runMissingForRead", {
        runId: runId.toString(),
      }),
    );
  }
  return run.status;
}
export function releaseRun(db: Database, sessionId: string, runId: number) {
  const orm = sessionDatabase(db),
    ownedInputs = orm.select({ id: inputs.id }).from(inputs).where(eq(inputs.runId, runId));
  orm.delete(runProgress).where(eq(runProgress.runId, runId)).run();
  orm.delete(activeStreams).where(inArray(activeStreams.inputId, ownedInputs)).run();
  carryPendingInputs(db, runId, sessionId);
}
