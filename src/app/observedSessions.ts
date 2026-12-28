import { raceSignal } from "race-signal";

import type { SessionInfo } from "../contracts/events";
import { RunFailure } from "../failures/details";
import { sessionNotFound } from "../failures/rejections";
import { localize } from "../i18n/server";
import type { AgentDatabase } from "../infrastructure/database/agentDatabase";
import {
  type ReasoningTranslation,
  storeReasoningTranslation,
} from "../infrastructure/database/records/transcript/reasoningTranslations";
import type { AppEvents } from "./events";
import type { AppRegistry, RegisteredSession } from "./registry";
import { UserMessageHistory } from "./userMessages";
export class ObservedSessions {
  private readonly completions = new Map<string, PromiseWithResolvers<string>>();
  isWaiting(id: string) {
    return this.completions.has(id);
  }
  async waitForCompletion(id: string, signal: AbortSignal) {
    signal.throwIfAborted();
    const completion = Promise.withResolvers<string>();
    this.completions.set(id, completion);
    try {
      return await raceSignal(completion.promise, signal);
    } finally {
      this.completions.delete(id);
    }
  }
  readonly userMessages: UserMessageHistory;
  constructor(
    db: AgentDatabase,
    private readonly registry: AppRegistry,
    private readonly events: AppEvents,
    private readonly project: (session: RegisteredSession) => SessionInfo,
  ) {
    this.userMessages = new UserMessageHistory(db.db);
    db.observe({
      checkpoint: (id, transcriptRevision) =>
        this.events.invalidateTranscript(id, { transcriptRevision }),
      stream: (id, event) => {
        this.events.notifyTranscript(id, event);
        if (event.kind === "user_appended") {
          this.refresh(id);
        }
      },
      userMessages: () => this.publishUserMessages(),
    });
  }
  add(id: string, userMessagesChanged: boolean) {
    const session = this.registry.refresh(id);
    if (userMessagesChanged) {
      this.publishUserMessages();
    }
    return this.publish(session);
  }
  remove(id: string) {
    this.completions.get(id)?.reject(sessionNotFound(id));
    this.registry.remove(id);
    this.events.notifyDeleted(id);
    this.publishUserMessages();
  }
  refresh(id: string, finalText?: string) {
    this.registry.require(id);
    const session = this.registry.refresh(id),
      result = this.publish(session),
      completion = this.completions.get(id);
    if (result.session.error) {
      completion?.reject(new RunFailure(result.session.error));
    } else if (finalText !== undefined) {
      completion?.resolve(finalText);
    } else if (session.runStatus === null) {
      completion?.reject(new Error(localize("runtime:run.finalTextMissing")));
    }
    return result;
  }
  publishActivity(id: string) {
    this.publish(this.registry.require(id));
  }
  saveTranslation(id: string, translation: ReasoningTranslation) {
    this.registry.read(id, (db) => storeReasoningTranslation(db, id, translation));
    this.refresh(id);
    return translation;
  }
  private publish(session: RegisteredSession) {
    const info = this.project(session);
    this.events.notifySession(info);
    return { session: info, stateId: this.events.stateId };
  }
  private publishUserMessages() {
    this.userMessages.invalidate();
    this.events.notifyUserMessages();
  }
}
