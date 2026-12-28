import type {
  AssistantMessage,
  ConversationMessage,
  ExecutionResult,
  ToolCall,
} from "../domain/conversation/messages";
import type { ModelStreamEvent } from "../domain/execution/modelStream";
import type { HookRuntime } from "../hooks/runtime";
export interface Agent {
  hooks: HookRuntime;
  invokeTool: (call: ToolCall, signal: AbortSignal) => Promise<ExecutionResult>;
  requestModel(
    messages: ConversationMessage[],
    signal: AbortSignal,
    waiting: () => void,
    write: (event: ModelStreamEvent) => Promise<void>,
  ): Promise<AssistantMessage>;
}
