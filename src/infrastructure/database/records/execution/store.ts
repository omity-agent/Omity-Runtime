import type { Database } from "bun:sqlite";

import type { ProgressUpdate, Transition } from "../../../../domain/execution/cursor";
import type { ExecutionEvent, RunEvent } from "../../../../domain/execution/lifecycle/decisions";
import type { HookPlanning } from "../../../../domain/execution/runStore";
import type {
  Outcome,
  StepKey,
  StepLease,
  StepRequest,
} from "../../../../domain/execution/workflow/steps";
import type { ControlCommand } from "../../../../domain/session/control";
import { afterCommit, reclaimDatabasePages, runTransaction } from "../../sqlite/connection";
import { discardProvisionalInputs, findToolStreamIdentity } from "../transcript/toolStreamIdentity";
import { applyExecution, recoverInterruptedRuns } from "./commit";
import { nextInputRow, pendingInputRows } from "./queue/workItems";
import { readProgress, saveProgress } from "./runs/progress";
import { claimStep, completeStep } from "./workflow/ledger";
import { planningContext } from "./workflow/planning";
import { commitProjection } from "./workflow/projection";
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
  claimStep(key: StepKey, request: StepRequest) {
    return claimStep(this.db, key, request);
  }
  completeStep(lease: StepLease, outcome: Outcome, visible: boolean) {
    completeStep(this.db, lease, outcome, visible);
  }
  readProgress(runId: number) {
    return readProgress(this.db, runId);
  }
  saveProgress(sessionId: string, update: ProgressUpdate) {
    saveProgress(this.db, sessionId, update);
  }
  hasModelResult(runId: number, version: number) {
    return Boolean(
      this.db
        .query(
          `SELECT 1 FROM execution_steps WHERE run_id=? AND version=? AND slot='model' AND outcome_id IS NOT NULL`,
        )
        .get(runId, version),
    );
  }
  commitTransition(sessionId: string, runId: number, version: number, transition: Transition) {
    runTransaction(
      this.db,
      () => commitProjection(this.db, sessionId, runId, version, transition),
      "immediate",
    );
  }
  planHooks(
    sessionId: string,
    runId: number,
    version: number,
    plan: (quota: HookPlanning) => Transition,
  ) {
    return runTransaction(this.db, () => {
      const result = plan(planningContext(this.db, sessionId));
      commitProjection(this.db, sessionId, runId, version, result);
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
