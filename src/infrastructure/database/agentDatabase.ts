import { type ConversationMessage } from "../../domain/conversation/messages";
import type { MessageDelta, ProgressUpdate } from "../../domain/execution/cursor";
import type { RunStore } from "../../domain/execution/runStore";
import type { StreamEventDraft } from "../../domain/execution/streamEvent";
import type { Control, QueuedInput, RunStatus } from "../../domain/session/control";
import { emptySessionDefinition, type SessionDefinition } from "../../domain/session/snapshot";
import type { ErrorDetails } from "../../failures/details";
import { deleteSessionStorage, resetSessionStorage } from "./maintenance";
import { InputSubmissionStore } from "./records/execution/acceptance";
import { consumeInputBatch } from "./records/execution/queue/admission";
import { runStatusRecord, setRunStatusRecord } from "./records/execution/runs/mutations";
import { ExecutionStore } from "./records/execution/store";
import {
  readToolCancellation,
  requestToolCancellation,
} from "./records/execution/toolCancellations";
import {
  consumeStepControlRecord,
  createSessionRecord,
  hasSessionRecord,
  readControlRecord,
  readProfilesRecord,
  readTranscriptRevisionRecord,
  readWorkspaceRecord,
  requireSessionRecord,
  touchInputSessionRecord,
  touchSessionRecord,
  writeControlRecord,
} from "./records/session/metadata";
import { observeTranscript } from "./records/transcript/journal";
import { loadMessages } from "./records/transcript/messages/history";
import { syncHistoryRecord } from "./records/transcript/messages/sync";
import { deleteStreamSegment, insertStreamEvent } from "./records/transcript/streamEvents";
import { closeDatabase, openSessionDatabase, runTransaction } from "./sqlite/connection";
export class AgentDatabase extends ExecutionStore implements RunStore {
  private readonly queueSubmissions = new InputSubmissionStore(this.db);
  constructor(path: string) {
    super(openSessionDatabase(path));
  }
  close() {
    closeDatabase(this.db);
  }
  [Symbol.dispose]() {
    this.close();
  }
  observe(observer: Parameters<typeof observeTranscript>[1]) {
    return observeTranscript(this.db, observer);
  }
  resetSession(
    sessionId: string,
    workspace: string,
    profiles: readonly string[] = [],
    initialDefinition: SessionDefinition = emptySessionDefinition(),
  ) {
    resetSessionStorage(this.db, sessionId, workspace, profiles, initialDefinition);
  }
  deleteSession(sessionId: string) {
    deleteSessionStorage(this.db, sessionId);
  }
  createSession(
    sessionId: string,
    workspace: string,
    profiles: readonly string[] = [],
    definition: SessionDefinition = emptySessionDefinition(),
    initialControl: Control = "running",
    tempKey?: string,
  ) {
    createSessionRecord(
      this.db,
      sessionId,
      workspace,
      profiles,
      definition,
      initialControl,
      tempKey,
    );
  }
  hasSession(sessionId: string) {
    return hasSessionRecord(this.db, sessionId);
  }
  workspace(sessionId: string) {
    return readWorkspaceRecord(this.db, sessionId);
  }
  profiles(sessionId: string) {
    return readProfilesRecord(this.db, sessionId);
  }
  appendUser(sessionId: string, content: string) {
    return this.queueSubmissions.appendUser(sessionId, content);
  }
  submitUser(sessionId: string, content: string, draftRevision: number, submissionId: string) {
    return this.queueSubmissions.submitUser(sessionId, content, draftRevision, submissionId);
  }
  consumeInput(sessionId: string, item: QueuedInput) {
    return this.consumeInputs(sessionId, [item])[0]!;
  }
  consumeInputs(sessionId: string, items: QueuedInput[], progress?: ProgressUpdate) {
    const results = consumeInputBatch(this.db, sessionId, items, progress);
    return results.map(({ id }) => id);
  }
  setRunStatus(runId: number, status: RunStatus, error?: ErrorDetails) {
    runTransaction(this.db, () => {
      const sessionId = setRunStatusRecord(this.db, runId, status, error);
      touchSessionRecord(this.db, sessionId);
    });
  }
  finalizeRun(sessionId: string, runId: number, status: "done" | "canceled") {
    runTransaction(this.db, () => {
      this.setRunStatus(runId, status);
      if (status === "canceled") {
        this.setControl(sessionId, "running");
      } else {
        consumeStepControlRecord(this.db, sessionId);
      }
    });
    this.storageReclaimPending = true;
  }
  runStatus(runId: number) {
    return runStatusRecord(this.db, runId);
  }
  transcriptRevision(sessionId: string) {
    return readTranscriptRevisionRecord(this.db, sessionId);
  }
  syncHistory(
    sessionId: string,
    messages: ConversationMessage[],
    change?: MessageDelta & ProgressUpdate,
  ) {
    runTransaction(this.db, () => syncHistoryRecord(this.db, sessionId, messages, change));
  }
  history(sessionId: string): ConversationMessage[] {
    return loadMessages(this.db, sessionId);
  }
  control(sessionId: string): Control {
    return readControlRecord(this.db, sessionId);
  }
  setControl(sessionId: string, control: Control) {
    writeControlRecord(this.db, sessionId, control);
  }
  requestToolCancellation(sessionId: string, callId: string) {
    requireSessionRecord(this.db, sessionId);
    return requestToolCancellation(this.db, sessionId, callId);
  }
  toolCancellation(sessionId: string, callId: string) {
    return readToolCancellation(this.db, sessionId, callId);
  }
  appendStream(sessionId: string, event: StreamEventDraft) {
    return runTransaction(this.db, () => insertStreamEvent(this.db, sessionId, event));
  }
  appendStreams(sessionId: string, events: readonly StreamEventDraft[]) {
    if (events.length === 0) {
      return;
    }
    runTransaction(this.db, () => {
      for (const event of events) {
        insertStreamEvent(this.db, sessionId, event);
      }
    });
  }
  discardStreamSegment(inputId: number, after: number) {
    runTransaction(this.db, () => {
      if (deleteStreamSegment(this.db, inputId, after) > 0) {
        touchInputSessionRecord(this.db, inputId);
      }
    });
  }
}
