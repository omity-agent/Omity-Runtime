import type { DisplayMessage } from "../contracts/projection";

export function completedBatchLength(
  { toolCalls, toolOutputs }: Pick<DisplayMessage, "toolCalls" | "toolOutputs">,
  resultId: (offset: number) => string | undefined,
) {
  if (toolCalls.length === 0) {
    return undefined;
  }
  const pending = new Set(toolCalls.map(({ id }) => id));
  if (pending.size !== toolCalls.length) {
    return undefined;
  }
  for (const { id, providerExecuted } of toolCalls) {
    if (toolOutputs && Object.hasOwn(toolOutputs, id)) {
      pending.delete(id);
    } else if (providerExecuted) {
      return undefined;
    }
  }
  let length = 1;
  while (pending.size > 0) {
    const id = resultId(length);
    if (!id || !pending.delete(id)) {
      return undefined;
    }
    length += 1;
  }
  return length;
}
export function batchLengthAt(messages: DisplayMessage[], index: number) {
  const request = messages[index];
  return request && completedBatchLength(request, (offset) => messages[index + offset]?.toolCallId);
}
