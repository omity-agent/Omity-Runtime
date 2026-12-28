import type { Context } from "hono";

import type { SessionFailure, SessionInfo, SyncPoint } from "../contracts/events";
import type { ModelRetryWarning } from "../domain/execution/retryWarning";
import type { StreamEvent } from "../domain/execution/streamEvent";
import { ContentChannel } from "./events/contentChannel";
import { StateChannel } from "./events/stateChannel";
export class AppEvents {
  private readonly content = new ContentChannel();
  private readonly state = new StateChannel();
  get stateId() {
    return this.state.stateId;
  }
  notifySession(session: SessionInfo) {
    this.state.notifySession(session);
  }
  notifyDeleted(sessionId: string) {
    this.state.notifyDeleted(sessionId);
  }
  notifyUserMessages() {
    this.state.notifyUserMessages();
  }
  notifyWarning(warning: ModelRetryWarning) {
    this.state.notifyWarning(warning);
  }
  notifyFailure(failure: SessionFailure) {
    this.state.notifyFailure(failure);
  }
  invalidateTranscript(sessionId: string, point: SyncPoint) {
    this.content.invalidate(sessionId, point);
  }
  notifyTranscript(sessionId: string, event: StreamEvent) {
    this.content.notify(sessionId, event);
  }
  streamState(c: Context, getSessions: () => SessionInfo[]) {
    return this.state.stream(c, getSessions);
  }
  streamContent(
    c: Context,
    sessionId: string,
    resume: { point: SyncPoint; deltas: StreamEvent[] },
  ) {
    return this.content.stream(c, sessionId, resume);
  }
}
