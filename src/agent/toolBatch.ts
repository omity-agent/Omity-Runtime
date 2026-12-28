import {
  type ConversationMessage,
  localCalls,
  type ToolCall,
} from "../domain/conversation/messages";
import { localize } from "../i18n/server";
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
  signal: AbortSignal,
  invoke: (call: ToolCall, signal: AbortSignal) => Promise<T>,
) {
  const batch = new AbortController(),
    combined = AbortSignal.any([signal, batch.signal]),
    tasks = calls.map((call) => invoke(call, combined));
  try {
    return await Promise.all(tasks);
  } catch (error) {
    batch.abort(error);
    await Promise.allSettled(tasks);
    throw error;
  }
}
