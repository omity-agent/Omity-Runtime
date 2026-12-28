import type {
  DisplayMessage,
  DisplayToolCall,
  ReasoningTranslation,
  TokenUsage,
} from "../../../contracts/transcript/records";
import type { ToolOutputSnapshot } from "../../../domain/conversation/toolContent";
import type { StreamEvent } from "../../../domain/execution/streamEvent";
import type { FilePathMatch } from "../../../fileLinks/types";
export type {
  DisplayMessage,
  DisplayQueue,
  DisplayToolCall,
  ReasoningTranslation,
  TokenUsage,
} from "../../../contracts/transcript/records";
export type DisplayRole = DisplayMessage["role"];
export type ToolCallPhase = "streaming" | "pending" | "running" | "completed";
export function canCancelToolCall(phase: ToolCallPhase, providerExecuted = false) {
  return !providerExecuted && (phase === "pending" || phase === "running");
}
export type DisplayEvent = StreamEvent;
export type DisplayToolOutput = ToolOutputSnapshot & { fileLinks?: FilePathMatch[] };
export interface TimelineMessage {
  id: number;
  key: string;
  optimistic?: true;
  pending?: true;
  role: DisplayRole;
  content: string;
  copyContent?: string;
  createdAt: number;
  usage?: TokenUsage;
  parts: TimelinePart[];
}
export type TimelinePart =
  | { type: "content"; content: string; fileLinks?: FilePathMatch[] }
  | {
      type: "reasoning";
      content: string;
      fileLinks?: FilePathMatch[];
      messageId?: string;
      streaming?: true;
      translations?: ReasoningTranslation[];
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
