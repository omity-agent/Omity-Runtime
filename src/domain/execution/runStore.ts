import type { ConversationMessage } from "../conversation/messages";
import type { Control, QueuedInput, RunStatus } from "../session/control";
import type { RunCursor } from "./cursor";
import type { HookToolOutput } from "./hookOutputs";
import type { RunEvent } from "./lifecycle/decisions";
import type { StreamEvent, StreamEventDraft } from "./streamEvent";
import type { ScheduledResponse, StepStore, WorkflowKey } from "./workflow/steps";
import type { Transition } from "./workflow/transitions";
export interface HookPlanning {
  schedule(modelId: string): ScheduledResponse;
  outputs(ids: string[]): HookToolOutput[];
  consume(hookId: string, limit: number): boolean;
}
interface RunQueue {
  nextInput(sessionId: string): QueuedInput | null;
  pendingInputs(sessionId: string): QueuedInput[];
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
  checkpoint(
    key: WorkflowKey,
    decide: (context: HookPlanning) => Transition,
  ): { transition: Transition; version: number };
  readProgress(
    runId: number,
  ): { action: RunCursor; version: number; transcriptRevision: number } | undefined;
}
