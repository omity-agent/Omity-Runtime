import type { SessionInfo } from "../contracts/events";
import type { SessionStatus } from "../domain/session/control";
import type { AskUserRequest } from "../infrastructure/toolbox/askUser";
import type { AppHosts } from "./hosts";
import type { AppRegistry, RegisteredSession } from "./registry";
import type { PendingTurns } from "./runtime/sessions/pendingTurns";

export class SessionState {
  constructor(
    private readonly registry: AppRegistry,
    private readonly hosts: Pick<AppHosts, "activity" | "error">,
    private readonly calls: Pick<PendingTurns, "has">,
  ) {}
  status({ control, runStatus, id, error }: RegisteredSession): SessionStatus {
    if (this.hosts.error(id)) {
      return "error";
    }
    if (control === "step" && runStatus !== null) {
      return "stepping";
    }
    if (error) {
      return "error";
    }
    if (control === "pause" || control === "pause_cancel") {
      const pausing =
        runStatus === "running" &&
        !this.registry
          .children(id)
          .some((child) => child.control === "pause" && this.calls.has(child.id));
      return pausing ? "pausing" : "paused";
    }
    if (runStatus === "paused") {
      return "paused";
    }
    if (runStatus === null) {
      return "idle";
    }
    const activity = this.hosts.activity(id);
    return runStatus === "pending" || activity === "idle" ? "waiting" : activity;
  }
  project(session: RegisteredSession, askUser: AskUserRequest | null): SessionInfo {
    const { control, runStatus, id } = session;
    return {
      askUser,
      createdAt: session.createdAt,
      error: this.hosts.error(id) ?? session.error,
      id,
      parentId: session.parentId ?? undefined,
      profile: session.profiles.at(-1),
      status: this.status(session),
      stepAvailable: runStatus === "paused" && (control === "running" || control === "pause"),
      title: session.title,
      updatedAt: session.updatedAt,
      workspace: session.workspace,
    };
  }
}
