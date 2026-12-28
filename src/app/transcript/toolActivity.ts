import { isPlainObject } from "es-toolkit";

import type { DisplayMessage, DisplayToolCall } from "../../contracts/transcript/records";
import { type ConversationMessage } from "../../domain/conversation/messages";
import { countTokens } from "../../domain/conversation/tokenizer";
import { toolResultValue } from "../../domain/conversation/toolResults";
import { displayToolInput, toolValueText } from "../../domain/tools/arguments";
import { providerOutputSnapshot } from "../../domain/tools/snapshots";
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
