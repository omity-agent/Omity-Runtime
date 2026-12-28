import { localize } from "../i18n/server";
import { type ConversationMessage, localCalls, type ToolCall } from "./messages/conversation";
export function pendingToolBatch(messages: ConversationMessage[]): ToolCall[] {
  const request = messages.at(-1),
    calls = request?.role === "assistant" ? localCalls(request) : [];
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
