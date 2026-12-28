import { type ControlCommand, isRunningStatus } from "../../../domain/session/control";
import { sessionProfileBusy } from "../../../failures/rejections";
import type { AgentDatabase } from "../../../infrastructure/database/agentDatabase";
import { requestControlRecord } from "../../../infrastructure/database/records/execution/control";
import { afterCommit, runTransaction } from "../../../infrastructure/database/sqlite/connection";
import type { AppHosts } from "../../hosts";
import type { AppRegistry, RegisteredSession } from "../../registry";
import type { SessionState } from "../../sessionState";
import type { PendingTurns } from "./pendingTurns";
export class SessionLifecycle {
  constructor(
    private readonly database: AgentDatabase,
    private readonly registry: AppRegistry,
    private readonly hosts: AppHosts,
    private readonly calls: PendingTurns,
    private readonly state: SessionState,
  ) {
    hosts.events.on("completed", calls.complete);
    hosts.events.on("canceled", calls.cancel);
    hosts.events.on("failure", calls.fail);
    hosts.events.on("failure", ({ sessionId }) => {
      runTransaction(database.db, () => this.forward(sessionId, "force_pause"));
    });
    registry.events.on("removed", calls.remove);
  }
  changeProfile(id: string, store: (session: RegisteredSession) => void) {
    const session = this.registry.require(id);
    if (isRunningStatus(this.state.status(session))) {
      throw sessionProfileBusy(id);
    }
    return this.hosts.withStoppedHost(id, session.workspace, () => {
      store(session);
      this.hosts.clearError(id);
    });
  }
  async submit(sessionId: string, content: string, revision: number, submissionId: string) {
    const session = this.registry.require(sessionId);
    await this.hosts.ensure(sessionId, session.workspace);
    const inputId = this.database.submitUser(sessionId, content, revision, submissionId);
    this.hosts.notify(sessionId);
    return inputId;
  }
  cancelTool(sessionId: string, callId: string) {
    this.registry.require(sessionId);
    return runTransaction(this.database.db, () => {
      const requestedAt = this.database.requestToolCancellation(sessionId, callId),
        child = this.registry.childForCall(sessionId, callId);
      if (child && this.calls.has(child.id)) {
        this.applyControl(child.id, "force_pause");
      }
      afterCommit(this.database.db, () => this.hosts.cancelTool(sessionId, callId, requestedAt));
      return { toolCallId: callId };
    });
  }
  async control(sessionId: string, control: ControlCommand) {
    const session = this.registry.require(sessionId);
    if (control === "running" || control === "step") {
      await this.hosts.ensure(sessionId, session.workspace);
    }
    runTransaction(
      this.database.db,
      () => {
        this.forward(sessionId, control);
        this.applyControl(sessionId, control);
      },
      "immediate",
    );
    return { control };
  }
  private forward(sessionId: string, control: ControlCommand) {
    if (control === "step") {
      return;
    }
    for (const { id } of this.registry.children(sessionId)) {
      if (control === "pause" || control === "force_pause" || this.calls.has(id)) {
        this.forward(id, control);
        this.applyControl(id, control);
      }
    }
  }
  async deleteSession(sessionId: string): Promise<void> {
    this.registry.require(sessionId);
    await this.hosts.withStoppedHost(sessionId, undefined, async () => {
      await Promise.all(
        this.registry.children(sessionId).map((child) => this.deleteSession(child.id)),
      );
      this.hosts.clearError(sessionId);
      this.database.deleteSession(sessionId);
    });
  }
  private applyControl(sessionId: string, control: ControlCommand) {
    requestControlRecord(this.database.db, sessionId, control);
    if (control === "cancel" && !this.hosts.has(sessionId)) {
      const run = this.database.nextInput(sessionId),
        { action } = this.database.recoverInterruptedSession(sessionId);
      if (run && action === "canceled") {
        afterCommit(this.database.db, () => this.calls.cancel({ runId: run.runId, sessionId }));
      }
    }
    afterCommit(this.database.db, () => this.hosts.notify(sessionId, control));
  }
}
