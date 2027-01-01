import type { SessionInfo } from "../contracts/events";
import { projectPlayback } from "../domain/execution/lifecycle/playback";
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
  status(session: RegisteredSession) {
    return this.playback(session).status;
  }
  private playback(session: RegisteredSession) {
    const { id } = session;
    return projectPlayback(session, {
      error: this.hosts.error(id),
      activity: this.hosts.activity(id),
      waitingOnPausedChild: () =>
        this.registry
          .children(id)
          .some((child) => child.control === "pause" && this.calls.has(child.id)),
    });
  }
  project(session: RegisteredSession, askUser: AskUserRequest | null): SessionInfo {
    const { id } = session;
    return {
      askUser,
      createdAt: session.createdAt,
      ...this.playback(session),
      id,
      parentId: session.parentId ?? undefined,
      profile: session.profiles.at(-1),
      title: session.title,
      updatedAt: session.updatedAt,
      workspace: session.workspace,
    };
  }
}
