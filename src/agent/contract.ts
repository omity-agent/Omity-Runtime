import type {
  AssistantMessage,
  ConversationMessage,
  ExecutionResult,
  ToolCall,
} from "../domain/conversation/messages";
import type { ModelStreamEvent } from "../domain/execution/modelStream";
import type { WorkflowHooks } from "../domain/execution/workflow/planner";
export interface Agent {
  hooks: WorkflowHooks;
  invokeTool: (call: ToolCall, signal: AbortSignal) => Promise<ExecutionResult>;
  requestModel(
    messages: ConversationMessage[],
    signal: AbortSignal,
    waiting: () => void,
    write: (event: ModelStreamEvent) => void,
  ): Promise<AssistantMessage>;
}
