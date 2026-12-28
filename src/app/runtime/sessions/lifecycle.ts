import type { ControlCommand } from "../../../domain/session/control";
import type { AgentDatabase } from "../../../infrastructure/database/agentDatabase";
import { requestControlRecord } from "../../../infrastructure/database/records/execution/control";
import type { AppHosts } from "../../hosts";
import type { ObservedSessions } from "../../observedSessions";
import type { AppRegistry } from "../../registry";
import { deleteStoredSession } from "./persistence";
export class SessionLifecycle {
  constructor(
    readonly database: AgentDatabase,
    readonly registry: AppRegistry,
    readonly hosts: AppHosts,
    readonly views: ObservedSessions,
  ) {}

  start(sessionId: string) {
    const { workspace } = this.registry.require(sessionId);
    this.hosts.clearError(sessionId);
    this.hosts.scheduleStart(sessionId, workspace);
    this.hosts.notify(sessionId);
  }
  hasSuspendedCall(parentId: string) {
    return this.registry
      .children(parentId)
      .some((child) => child.control === "pause" && this.views.isWaiting(child.id));
  }
  pauseDelegatedCall(parentId: string, callId: string) {
    const child = this.registry.childForCall(parentId, callId);
    if (child && this.views.isWaiting(child.id)) {
      this.applyControl(child.id, "force_pause");
    }
  }
  async control(sessionId: string, control: ControlCommand) {
    const session = this.registry.require(sessionId);
    if (control === "running" || control === "step") {
      await this.hosts.ensure(sessionId, session.workspace);
    }
    this.forward(sessionId, control);
    this.applyControl(sessionId, control);
    return { control };
  }
  forward(sessionId: string, control: ControlCommand) {
    if (control === "step") {
      return;
    }
    for (const { id } of this.registry.children(sessionId)) {
      if (control === "pause" || control === "force_pause" || this.views.isWaiting(id)) {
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
      try {
        deleteStoredSession(this.database, sessionId);
      } finally {
        if (!this.database.hasSession(sessionId)) {
          this.hosts.clearError(sessionId);
          this.views.remove(sessionId);
        }
      }
    });
  }
  private applyControl(sessionId: string, control: ControlCommand) {
    requestControlRecord(this.database.db, sessionId, control);
    if (control === "cancel" && !this.hosts.has(sessionId)) {
      this.database.recoverInterruptedSession(sessionId);
    }
    this.hosts.notify(sessionId, control);
    this.views.refresh(sessionId);
  }
}
