import type { SessionInfo } from "../contracts/events";
import type { AgentDatabase } from "../infrastructure/database/agentDatabase";
import type { AppEvents } from "./events";
import type { AppRegistry, RegisteredSession } from "./registry";
import { UserMessageHistory } from "./userMessages";
export class ObservedSessions {
  readonly userMessages: UserMessageHistory;
  constructor(
    database: AgentDatabase,
    private readonly registry: AppRegistry,
    private readonly events: AppEvents,
    private readonly project: (session: RegisteredSession) => SessionInfo,
  ) {
    this.userMessages = new UserMessageHistory(database.db);
    registry.events.on("changed", (id) => events.notifySession(project(registry.require(id))));
    registry.events.on("removed", (id) => events.notifyDeleted(id));
    registry.events.on("userMessages", () => {
      this.userMessages.invalidate();
      events.notifyUserMessages();
    });
    database.observe({
      checkpoint: (id, transcriptRevision) =>
        events.invalidateTranscript(id, { transcriptRevision }),
      stream: (id, event) => events.notifyTranscript(id, event),
    });
  }
  sessions() {
    return this.registry.list().map(this.project);
  }
  snapshot(id: string) {
    return { session: this.project(this.registry.require(id)), stateId: this.events.stateId };
  }
}
