import { isPlainObject } from "es-toolkit";

import type { DisplayPart } from "../../contracts/transcript/records";
import { messageContentToText } from "../../domain/conversation/content";
import type { AssistantMessage } from "../../domain/conversation/messages";
import { messageReasoning } from "../../domain/conversation/reasoning";
import { countTokens } from "../../domain/conversation/tokenizer";
import { toolResultValue } from "../../domain/conversation/toolResults";
import { displayToolInput, toolValueText } from "../../domain/tools/arguments";
import { providerOutputSnapshot } from "../../domain/tools/snapshots";

export function assistantParts(message: AssistantMessage, messageId: number, complete: boolean) {
  const parts: DisplayPart[] = [],
    outputs = new Map<string, ReturnType<typeof providerOutputSnapshot>>(),
    reasoning = messageReasoning(message);
  if (reasoning.trim())
    parts.push({ type: "reasoning", content: reasoning, messageId: message.id });
  let index = 0,
    text = "";
  for (const part of message.content) {
    if (part.type === "text") {
      if (!part.text.trim()) continue;
      text += part.text;
      parts.push({ type: "content", content: part.text });
    } else if (part.type === "tool-result") {
      outputs.set(part.toolCallId, providerOutputSnapshot(toolResultValue(part.output)));
    } else if (part.type === "tool-call") {
      const input = part.providerExecuted ? displayToolInput(part.input) : part.input,
        raw = toolValueText(input);
      parts.push({
        type: "tool",
        key: `message:${message.id}:index:${index.toString()}`,
        batch: { messageId, complete },
        call: {
          id: part.toolCallId,
          index,
          messageId: message.id,
          name: part.toolName,
          input,
          inputTokens: countTokens(raw),
          ...(part.providerExecuted ? { providerExecuted: true } : {}),
          ...(isPlainObject(input) ? {} : { rawInput: raw }),
        },
      });
      index += 1;
    }
  }
  const copyContent = messageContentToText(message),
    plain = parts.length === 0 || (parts.length === 1 && parts[0]?.type === "content");
  return {
    role: "assistant" as const,
    content: plain ? text : parts,
    ...(copyContent === text ? {} : { copyContent }),
    ...(outputs.size ? { toolOutputs: Object.fromEntries(outputs) } : {}),
  };
}
