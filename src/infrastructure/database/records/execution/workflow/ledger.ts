import type { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";

import { and, eq, isNull } from "drizzle-orm";

import {
  type Outcome,
  outcomeSchema,
  type StepKey,
  type StepLease,
  type StepRequest,
} from "../../../../../domain/execution/workflow/steps";
import { toolOutputSnapshot } from "../../../../../domain/tools/snapshots";
import { localize } from "../../../../../i18n/server";
import { executionSteps, outcomes, runProgress, runs } from "../../../schema";
import { runTransaction, sessionDatabase } from "../../../sqlite/connection";
import { insertStreamEvent } from "../../transcript/streamEvents";

function identity({ runId, version, slot }: StepKey) {
  return and(
    eq(executionSteps.runId, runId),
    eq(executionSteps.version, version),
    eq(executionSteps.slot, slot),
  );
}
function conflict(): never {
  throw new Error(localize("database:execution.progressConflict"));
}
function assertCurrent(db: Database, { sessionId, runId, version }: StepKey) {
  const row = sessionDatabase(db)
    .select({ version: runProgress.version })
    .from(runProgress)
    .innerJoin(runs, eq(runs.id, runProgress.runId))
    .where(and(eq(runs.id, runId), eq(runs.sessionId, sessionId), eq(runs.status, "running")))
    .get();
  if (row?.version !== version) conflict();
}
export function claimStep(db: Database, key: StepKey, request: StepRequest): StepLease {
  return runTransaction(
    db,
    () => {
      assertCurrent(db, key);
      const orm = sessionDatabase(db),
        attempt = randomUUID(),
        { runId, version, slot } = key;
      const acquired = orm
        .insert(executionSteps)
        .values({ sessionId: key.sessionId, runId, version, slot, attempt, request })
        .onConflictDoUpdate({
          target: [executionSteps.runId, executionSteps.version, executionSteps.slot],
          set: { attempt },
          setWhere: isNull(executionSteps.outcomeId),
        })
        .returning({ attempt: executionSteps.attempt })
        .get();
      if (acquired) return { ...key, attempt };
      const row = orm.select().from(executionSteps).where(identity(key)).get();
      if (!row?.outcomeId) conflict();
      return {
        ...key,
        attempt: row.attempt,
        completed: readOutcome(db, key.sessionId, row.outcomeId),
      };
    },
    "immediate",
  );
}
export function completeStep(db: Database, key: StepLease, outcome: Outcome, visible: boolean) {
  runTransaction(
    db,
    () => {
      assertCurrent(db, key);
      const { sessionId, slot } = key;
      let finishedEvent: number | undefined;
      if ("message" in outcome) {
        if (outcome.message.toolCallId !== slot) conflict();
        if (visible) {
          const stream = db
            .query<
              { inputId: number; messageId: string; partId: string; kind: string },
              [string, string]
            >(
              `SELECT input_id AS inputId,message_id AS messageId,part_id AS partId,kind
           FROM active_streams WHERE session_id=? AND call_id=?
           AND kind IN ('tool_started','tool_finished') ORDER BY id DESC LIMIT 1`,
            )
            .get(sessionId, slot);
          if (stream?.kind === "tool_started") {
            finishedEvent = insertStreamEvent(db, sessionId, {
              ...stream,
              kind: "tool_finished",
              value: { callId: slot, output: toolOutputSnapshot(outcome.message) },
            }).id;
          }
        }
      }
      const outcomeId = "message" in outcome ? outcome.message.id : outcome.response.id;
      sessionDatabase(db)
        .insert(outcomes)
        .values({ sessionId, id: outcomeId, value: outcome })
        .run();
      const result = sessionDatabase(db)
        .update(executionSteps)
        .set({ outcomeId, finishedEvent })
        .where(
          and(
            identity(key),
            eq(executionSteps.attempt, key.attempt),
            isNull(executionSteps.outcomeId),
          ),
        )
        .run();
      if (result.changes !== 1) conflict();
    },
    "immediate",
  );
}
export function readOutcome(db: Database, sessionId: string, id: string) {
  const row = sessionDatabase(db)
    .select({ value: outcomes.value })
    .from(outcomes)
    .where(and(eq(outcomes.sessionId, sessionId), eq(outcomes.id, id)))
    .get();
  if (!row) conflict();
  return outcomeSchema.parse(row.value);
}
