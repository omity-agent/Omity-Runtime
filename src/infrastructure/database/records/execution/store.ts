import type { Database } from "bun:sqlite";

import { and, eq, inArray, ne, or } from "drizzle-orm";

import type { ProgressUpdate, Transition } from "../../../../domain/execution/cursor";
import type { HookQuota } from "../../../../domain/execution/runStore";
import type { ErrorDetails } from "../../../../failures/details";
import { activeStreams, runProgress, sessions } from "../../schema";
import { activeRuns, inputs, runs } from "../../schema/execution";
import { reclaimDatabasePages, runTransaction, sessionDatabase } from "../../sqlite/connection";
import {
  consumeStepControlRecord,
  readControlRecord,
  touchSessionRecord,
  writeControlRecord,
} from "../session/metadata";
import { pruneUnreferencedMessages } from "../transcript/messages/writing";
import { discardProvisionalInputs, findToolStreamIdentity } from "../transcript/toolStreamIdentity";
import { consumeHookUsage } from "./hookUsage";
import {
  activeInputRows,
  consumedInputRows,
  nextInputRow,
  pendingInputRows,
} from "./queue/workItems";
import { pauseRunRecord } from "./runs/mutations";
import { readProgress, saveProgress } from "./runs/progress";
function recoverInterruptedSessionRecord(db: Database, sessionId: string) {
  const active = activeInputRows(db, sessionId),
    control = readControlRecord(db, sessionId);
  let action: "paused" | "canceled" | "none" = "none";
  if (control === "cancel") {
    if (active.length > 0) {
      cancelActiveRuns(db, sessionId);
      action = "canceled";
    }
    writeControlRecord(db, sessionId, "running");
  } else if (active.length > 0) {
    const paused = sessionDatabase(db)
        .update(runs)
        .set({ status: "paused" })
        .where(and(eq(runs.sessionId, sessionId), inArray(runs.status, ["pending", "running"])))
        .run(),
      controlChanged = writeControlRecord(db, sessionId, "pause");
    if (paused.changes > 0 && !controlChanged) {
      touchSessionRecord(db, sessionId);
    }
    action = "paused";
  } else if (control === "pause_cancel" || control === "step") {
    writeControlRecord(db, sessionId, "pause");
  }
  return { action, activeItems: active.length };
}
function cancelActiveRuns(db: Database, sessionId: string) {
  const orm = sessionDatabase(db),
    ownedRuns = orm
      .select({ id: runs.id })
      .from(runs)
      .where(and(eq(runs.sessionId, sessionId), activeRuns())),
    activeInputs = orm
      .select({ id: inputs.id })
      .from(inputs)
      .where(and(inArray(inputs.runId, ownedRuns), ne(inputs.delivery, "canceled")));
  orm.delete(activeStreams).where(inArray(activeStreams.inputId, activeInputs)).run();
  orm.delete(runProgress).where(inArray(runProgress.runId, ownedRuns)).run();
  orm
    .update(runs)
    .set({ error: null, status: "canceled" })
    .where(and(eq(runs.sessionId, sessionId), activeRuns()))
    .run();
  orm
    .update(inputs)
    .set({ delivery: "canceled" })
    .where(and(eq(inputs.sessionId, sessionId), eq(inputs.delivery, "pending")))
    .run();
  pruneUnreferencedMessages(db, sessionId);
}
export class ExecutionStore {
  protected storageReclaimPending = false;
  constructor(readonly db: Database) {}
  reclaimStorageIfPending() {
    if (!this.storageReclaimPending) {
      return true;
    }
    const reclaimed = reclaimDatabasePages(this.db);
    this.storageReclaimPending = !reclaimed;
    return reclaimed;
  }
  readProgress(runId: number) {
    return readProgress(this.db, runId);
  }
  saveProgress(sessionId: string, update: ProgressUpdate) {
    saveProgress(this.db, sessionId, update);
  }
  planHooks(
    sessionId: string,
    runId: number,
    version: number,
    plan: (quota: HookQuota) => Transition,
  ) {
    return runTransaction(this.db, () => {
      const result = plan({
        consume: (hookId, limit) => consumeHookUsage(this.db, sessionId, hookId, limit),
      });
      if (!result.messages) {
        this.saveProgress(sessionId, { next: result.next, runId, version });
      }
      return result;
    });
  }
  discardProvisionalInputs(sessionId: string, messageId: string, partIds: string[]) {
    discardProvisionalInputs(this.db, sessionId, messageId, partIds);
  }
  findToolStreamIdentity(sessionId: string, callId: string) {
    return findToolStreamIdentity(this.db, sessionId, callId);
  }
  pendingInputs(sessionId: string) {
    return pendingInputRows(this.db, sessionId);
  }
  consumedInputs(sessionId: string, runId: number) {
    return consumedInputRows(this.db, sessionId, runId);
  }
  nextInput(sessionId: string) {
    return nextInputRow(this.db, sessionId);
  }
  activeInputs(sessionId: string) {
    return activeInputRows(this.db, sessionId);
  }
  pauseRun(sessionId: string, runId: number, error?: ErrorDetails) {
    return runTransaction(this.db, () => {
      const controlChanged = writeControlRecord(this.db, sessionId, "pause"),
        paused = pauseRunRecord(this.db, sessionId, runId, error);
      if (paused > 0 && !controlChanged) {
        touchSessionRecord(this.db, sessionId);
      }
      return paused;
    });
  }
  pauseCompletedStep(sessionId: string, runId: number) {
    return runTransaction(this.db, () => {
      if (!consumeStepControlRecord(this.db, sessionId)) {
        return false;
      }
      pauseRunRecord(this.db, sessionId, runId);
      return true;
    });
  }
  recoverInterruptedRuns() {
    const { db } = this;
    runTransaction(
      db,
      () => {
        const interrupted = sessionDatabase(db)
          .select({ id: sessions.id })
          .from(sessions)
          .leftJoin(runs, and(eq(runs.sessionId, sessions.id), activeRuns()))
          .where(
            or(
              inArray(runs.status, ["pending", "running"]),
              inArray(sessions.control, ["cancel", "pause_cancel", "step"]),
            ),
          )
          .all();
        for (const { id } of interrupted) {
          recoverInterruptedSessionRecord(db, id);
        }
      },
      "immediate",
    );
  }
  recoverInterruptedSession(sessionId: string) {
    return runTransaction(this.db, () => recoverInterruptedSessionRecord(this.db, sessionId));
  }
}
