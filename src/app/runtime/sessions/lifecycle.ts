import { playback } from "../../../domain/execution/lifecycle/playback";
import { type ControlCommand, isRunningStatus } from "../../../domain/session/control";
import { sessionProfileBusy } from "../../../failures/rejections";
import type { AgentDatabase } from "../../../infrastructure/database/agentDatabase";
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
      if (child && child.runStatus !== null && this.calls.has(child.id)) {
        this.applyControl(child.id, "force_pause");
      }
      afterCommit(this.database.db, () => this.hosts.cancelTool(sessionId, callId, requestedAt));
      return { toolCallId: callId };
    });
  }
  async control(sessionId: string, control: ControlCommand) {
    const session = this.registry.require(sessionId);
    if (playback[control].control !== "pause") {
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
    const scope = playback[control].children;
    if (scope === "none") {
      return;
    }
    for (const { id, runStatus } of this.registry.children(sessionId)) {
      if (runStatus === null) continue;
      if (scope === "awaited" && !this.calls.has(id)) continue;
      this.forward(id, control);
      this.applyControl(id, control);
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
    this.database.requestControl(sessionId, control);
    afterCommit(this.database.db, () => this.hosts.notify(sessionId, control));
  }
}
