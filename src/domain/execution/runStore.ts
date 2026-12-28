import type { ErrorDetails } from "../../failures/details";
import type { ConversationMessage } from "../conversation/messages";
import type { Control, QueuedInput, RunStatus } from "../session/control";
import type { MessageDelta, ProgressUpdate, RunCursor, Transition } from "./cursor";
import type { PlainStreamEventDraft, StreamEvent, StreamEventDraft } from "./streamEvent";
export interface HookQuota {
  consume(hookId: string, limit: number): boolean;
}
interface RunQueue {
  nextInput(sessionId: string): QueuedInput | null;
  pendingInputs(sessionId: string): QueuedInput[];
  consumedInputs(sessionId: string, runId: number): QueuedInput[];
  consumeInputs(sessionId: string, items: QueuedInput[], update: ProgressUpdate): number[];
  control(sessionId: string): Control;
  setControl(sessionId: string, control: Control): void;
  runStatus(runId: number): RunStatus;
  setRunStatus(runId: number, status: RunStatus, error?: ErrorDetails): void;
  pauseRun(sessionId: string, runId: number, error?: ErrorDetails): void;
  pauseCompletedStep(sessionId: string, runId: number): boolean;
  finalizeRun(sessionId: string, runId: number, status: "canceled" | "done"): void;
}
interface RunStream {
  transcriptRevision(sessionId: string): number;
  appendStream(sessionId: string, event: StreamEventDraft): StreamEvent | Promise<StreamEvent>;
  appendPlainStreams(sessionId: string, events: readonly PlainStreamEventDraft[]): void;
  discardStreamSegment(inputId: number, after: number): void;
  discardProvisionalInputs(sessionId: string, messageId: string, partIds: string[]): void;
  findToolStreamIdentity(
    sessionId: string,
    callId: string,
  ): { messageId: string; partId: string } | null;
  toolCancellation(sessionId: string, callId: string): number | undefined;
}
export interface RunStore extends RunQueue, RunStream {
  reclaimStorageIfPending(): boolean;
  history(sessionId: string): ConversationMessage[];
  syncHistory(
    sessionId: string,
    messages: ConversationMessage[],
    change: MessageDelta & ProgressUpdate,
  ): Promise<void>;
  readProgress(
    runId: number,
  ): { action: RunCursor; version: number; transcriptRevision: number } | undefined;
  saveProgress(sessionId: string, update: ProgressUpdate): void;
  planHooks(
    sessionId: string,
    runId: number,
    version: number,
    plan: (quota: HookQuota) => Transition,
  ): Transition;
}
