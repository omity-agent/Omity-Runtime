import { isPlainObject } from "es-toolkit";

import { type ConversationMessage } from "../../../agent/messages/conversation";
import { toolResultValue } from "../../../agent/messages/toolResults";
import { countTokens } from "../../../runtime/tokenizer";
import { displayToolInput, toolValueText } from "../../../runtime/tools/arguments";
import { providerOutputSnapshot } from "../../../runtime/tools/snapshots";
import type { DisplayMessage, DisplayToolCall } from "../contracts/projection";
export function extractToolActivity(
  message: ConversationMessage,
): Pick<DisplayMessage, "toolCalls" | "toolOutputs"> {
  const toolCalls: DisplayToolCall[] = [];
  if (message?.role !== "assistant") {
    return { toolCalls };
  }
  const outputs = new Map<string, ReturnType<typeof providerOutputSnapshot>>();
  for (const part of message.content) {
    if (part.type === "tool-result") {
      outputs.set(part.toolCallId, providerOutputSnapshot(toolResultValue(part.output)));
    } else if (part.type === "tool-call") {
      const input = part.providerExecuted ? displayToolInput(part.input) : part.input,
        text = toolValueText(input);
      toolCalls.push({
        ...identity(part.toolCallId, part.toolName),
        input,
        inputTokens: countTokens(text),
        ...(part.providerExecuted ? { providerExecuted: true as const } : {}),
        ...(isPlainObject(input) ? {} : { rawInput: text }),
      });
    }
  }
  return { toolCalls, ...(outputs.size > 0 ? { toolOutputs: Object.fromEntries(outputs) } : {}) };
  function identity(id: string | undefined, name: string) {
    const index = toolCalls.length;
    return {
      id: id ?? `tool-${index.toString()}`,
      index,
      name,
      ...(message.id ? { messageId: message.id } : {}),
      ...(id ? {} : { temporary: true as const }),
    };
  }
}
