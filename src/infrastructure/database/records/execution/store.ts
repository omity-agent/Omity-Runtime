import type { Database } from "bun:sqlite";

import type { ProgressUpdate, Transition } from "../../../../domain/execution/cursor";
import type { ExecutionEvent, RunEvent } from "../../../../domain/execution/lifecycle/decisions";
import type { HookQuota } from "../../../../domain/execution/runStore";
import type { ControlCommand } from "../../../../domain/session/control";
import { afterCommit, reclaimDatabasePages, runTransaction } from "../../sqlite/connection";
import { discardProvisionalInputs, findToolStreamIdentity } from "../transcript/toolStreamIdentity";
import { applyExecution, recoverInterruptedRuns } from "./commit";
import { consumeHookUsage } from "./hookUsage";
import { nextInputRow, pendingInputRows } from "./queue/workItems";
import { readProgress, saveProgress } from "./runs/progress";
export class ExecutionStore {
  private storageReclaimPending = false;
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
  nextInput(sessionId: string) {
    return nextInputRow(this.db, sessionId);
  }
  requestControl(sessionId: string, command: ControlCommand) {
    this.commit(sessionId, { kind: "command", command });
  }
  transition(sessionId: string, event: RunEvent) {
    return this.commit(sessionId, event);
  }
  private commit(sessionId: string, event: ExecutionEvent) {
    return runTransaction(
      this.db,
      () => {
        const changed = applyExecution(this.db, sessionId, event);
        if (event.kind === "finish") {
          afterCommit(this.db, () => {
            this.storageReclaimPending = true;
          });
        }
        return changed;
      },
      "immediate",
    );
  }
  recoverInterruptedRuns() {
    recoverInterruptedRuns(this.db);
  }
}
