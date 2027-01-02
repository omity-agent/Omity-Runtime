import type {
  DisplayMessage,
  DisplayToolCall,
  TokenUsage,
} from "../../../contracts/transcript/records";
import type { ToolOutputSnapshot } from "../../../domain/conversation/toolContent";
import type { StreamEvent } from "../../../domain/execution/streamEvent";
export type {
  DisplayMessage,
  DisplayToolCall,
  ReasoningTranslation,
  TokenUsage,
} from "../../../contracts/transcript/records";
export type DisplayRole = DisplayMessage["role"];
export type ToolCallPhase = "streaming" | "interrupted" | "pending" | "running" | "completed";
export function canCancelToolCall(phase: ToolCallPhase, call: DisplayToolCall) {
  return !call.temporary && !call.providerExecuted && (phase === "pending" || phase === "running");
}
export type DisplayEvent = StreamEvent;
export type DisplayToolOutput = ToolOutputSnapshot;
export interface TimelineMessage {
  id: number;
  key: string;
  queuedInputId?: number;
  pending?: true;
  role: DisplayRole;
  content: string;
  copyContent?: string;
  createdAt: number;
  usage?: TokenUsage;
  parts: TimelinePart[];
}
export type TimelinePart =
  | { type: "content"; content: string; streaming?: true }
  | {
      type: "reasoning";
      content: string;
      messageId?: string;
      streaming?: true;
    }
  | ({
      type: "tool";
      batch?: { messageId: number; complete: boolean };
      call: DisplayToolCall;
      key: string;
    } & (
      | { phase: Exclude<ToolCallPhase, "completed">; output?: DisplayToolOutput }
      | { phase: "completed"; output: DisplayToolOutput }
    ));
