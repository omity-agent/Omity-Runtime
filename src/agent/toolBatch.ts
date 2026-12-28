import { AIMessage, type BaseMessage, type ToolCall } from "@langchain/core/messages";

import { requireCallId } from "../hooks/plan";
import { localize } from "../i18n/server";
type IdentifiedToolCall = ToolCall & { id: string };
export function pendingToolBatch(messages: BaseMessage[]): IdentifiedToolCall[] {
  const request = messages.at(-1),
    calls = (request && AIMessage.isInstance(request) ? (request.tool_calls ?? []) : []).filter(
      identifiedToolCall,
    );
  if (calls.length === 0) {
    throw new Error(localize("agent:batch.noPendingToolCalls"));
  }
  return calls;
}
export async function invokeToolBatch<T>(
  calls: ToolCall[],
  invoke: (call: ToolCall) => Promise<T>,
): Promise<T[]> {
  const results = await Promise.allSettled(calls.map(invoke)),
    outputs: T[] = [];
  for (const result of results) {
    if (result.status === "rejected") {
      throw result.reason;
    }
    outputs.push(result.value);
  }
  return outputs;
}
function identifiedToolCall(call: ToolCall): call is IdentifiedToolCall {
  requireCallId(call);
  return true;
}
