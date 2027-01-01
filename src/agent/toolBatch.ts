import type { ToolCall } from "../domain/conversation/messages";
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
