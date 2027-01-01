import type { Database } from "bun:sqlite";

import type { ExecutionEvent, RunEvent } from "../../../../domain/execution/lifecycle/decisions";
import type { HookPlanning } from "../../../../domain/execution/runStore";
import type {
  Outcome,
  StepKey,
  StepLease,
  StepRequest,
  WorkflowKey,
} from "../../../../domain/execution/workflow/steps";
import type { Transition } from "../../../../domain/execution/workflow/transitions";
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
  hasStepOutcome({ sessionId, runId, version, slot }: StepKey) {
    return Boolean(
      this.db
        .query(
          `SELECT 1 FROM execution_steps WHERE session_id=? AND run_id=? AND version=? AND slot=? AND outcome_id IS NOT NULL`,
        )
        .get(sessionId, runId, version, slot),
    );
  }
  checkpoint(key: WorkflowKey, decide: (context: HookPlanning) => Transition) {
    return runTransaction(
      this.db,
      () => {
        const { sessionId, runId } = key,
          transition = decide(planningContext(this.db, sessionId));
        commitProjection(this.db, sessionId, runId, transition);
        const committed = saveProgress(this.db, key, transition.next, "running");
        return { transition, version: committed };
      },
      "immediate",
    );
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
