import type { ConversationMessage } from "../conversation/messages";
import type { Control, QueuedInput, RunStatus } from "../session/control";
import type { ProgressUpdate, RunCursor, Transition } from "./cursor";
import type { HookToolOutput } from "./hookOutputs";
import type { RunEvent } from "./lifecycle/decisions";
import type { StreamEvent, StreamEventDraft } from "./streamEvent";
import type { ScheduledResponse, StepStore } from "./workflow/steps";
export interface HookPlanning {
  schedule(modelId: string): ScheduledResponse;
  outputs(ids: string[]): HookToolOutput[];
  consume(hookId: string, limit: number): boolean;
}
interface RunQueue {
  nextInput(sessionId: string): QueuedInput | null;
  pendingInputs(sessionId: string): QueuedInput[];
  consumeInputs(sessionId: string, items: QueuedInput[], update: ProgressUpdate): void;
  control(sessionId: string): Control;
  runStatus(runId: number): RunStatus;
  transition(sessionId: string, event: RunEvent): boolean;
}
interface RunStream {
  transcriptRevision(sessionId: string): number;
  appendStream(sessionId: string, event: StreamEventDraft): StreamEvent;
  appendStreams(sessionId: string, events: readonly StreamEventDraft[]): void;
  discardStreamSegment(inputId: number, after: number): void;
  discardProvisionalInputs(sessionId: string, messageId: string, partIds: string[]): void;
  findToolStreamIdentity(
    sessionId: string,
    callId: string,
  ): { messageId: string; partId: string } | null;
  toolCancellation(sessionId: string, callId: string): number | undefined;
}
export interface RunStore extends RunQueue, RunStream, StepStore {
  reclaimStorageIfPending(): boolean;
  history(sessionId: string): ConversationMessage[];
  hasModelResult(runId: number, version: number): boolean;
  commitTransition(sessionId: string, runId: number, version: number, transition: Transition): void;
  readProgress(
    runId: number,
  ): { action: RunCursor; version: number; transcriptRevision: number } | undefined;
  planHooks(
    sessionId: string,
    runId: number,
    version: number,
    plan: (quota: HookPlanning) => Transition,
  ): Transition;
}
