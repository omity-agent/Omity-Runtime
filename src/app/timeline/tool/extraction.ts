import { AIMessage, type BaseMessage } from "@langchain/core/messages";
import { isPlainObject } from "es-toolkit";

import { assistantContent } from "../../../agent/messages/assistantContent";
import { toolResultValue } from "../../../agent/messages/toolResults";
import { countTokens } from "../../../runtime/tokenizer";
import {
  displayToolInput,
  freeformCallInput,
  toolValueText,
} from "../../../runtime/tools/arguments";
import { providerOutputSnapshot } from "../../../runtime/tools/snapshots";
import type { DisplayMessage, DisplayToolCall } from "../contracts/projection";
export function extractToolActivity(
  message: BaseMessage,
): Pick<DisplayMessage, "toolCalls" | "toolOutputs"> {
  const toolCalls: DisplayToolCall[] = [];
  if (!AIMessage.isInstance(message)) {
    return { toolCalls };
  }
  const outputs = new Map<string, ReturnType<typeof providerOutputSnapshot>>();
  for (const part of assistantContent(message)) {
    if (part.type === "tool-result") {
      outputs.set(part.toolCallId, providerOutputSnapshot(toolResultValue(part.output)));
    } else if (part.type === "tool-call") {
      const input = displayToolInput(part.input),
        text = toolValueText(input);
      toolCalls.push({
        ...identity(part.toolCallId, part.toolName),
        input,
        inputTokens: countTokens(text),
        providerExecuted: true,
        ...(isPlainObject(input) ? {} : { rawInput: text }),
      });
    }
  }
  for (const call of message.tool_calls ?? []) {
    const rawInput = freeformCallInput(call);
    toolCalls.push({
      ...identity(call.id, call.name),
      input: call.args,
      inputTokens: countTokens(rawInput ?? toolValueText(call.args)),
      ...(rawInput === undefined ? {} : { rawInput }),
    });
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
