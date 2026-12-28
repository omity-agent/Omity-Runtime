import type { ModelMessage } from "ai";
import { isPlainObject } from "es-toolkit";

import { assistantMessage, type AssistantPart } from "../../../domain/conversation/messages";
import { trimFreeformInput } from "../../../domain/tools/toolInput";
import { localize } from "../../../i18n/server";
import { omitToolItemIds } from "./providerOptions";
export function assistantResponse(messages: ModelMessage[], responseId: string) {
  const parts: AssistantPart[] = [];
  for (const message of messages) {
    if (message.role !== "assistant" && message.role !== "tool") {
      throw new Error(localize("agent:stream.roleUnsupported", { role: message.role }));
    }
    if (typeof message.content === "string") {
      parts.push({ text: message.content, type: "text" });
      continue;
    }
    for (const part of message.content) {
      switch (part.type) {
        case "custom": {
          if (part.kind !== "anthropic.message_start") {
            parts.push(part);
          }
          break;
        }
        case "reasoning":
        case "text":
        case "tool-result": {
          parts.push(part);
          break;
        }
        case "tool-call": {
          if (part.providerExecuted) {
            parts.push({ ...part, providerExecuted: true });
            break;
          }
          const { input, providerOptions, ...call } = part;
          if (!call.toolCallId) {
            throw new Error(
              localize("agent:messages.toolCallIdMissing", { toolName: call.toolName }),
            );
          }
          if (typeof input !== "string" && !isPlainObject(input)) {
            throw new Error(
              localize("agent:stream.structuredInputNotObject", { toolName: call.toolName }),
            );
          }
          const options = providerOptions && omitToolItemIds(providerOptions);
          parts.push({
            ...call,
            input: typeof input === "string" ? trimFreeformInput(input) : input,
            providerExecuted: false,
            ...(options ? { providerOptions: options } : {}),
          });
          break;
        }
        default: {
          throw new Error(localize("agent:messages.typeUnsupported", { messageType: part.type }));
        }
      }
    }
  }
  return assistantMessage(parts, `${responseId}:assistant:0`);
}
