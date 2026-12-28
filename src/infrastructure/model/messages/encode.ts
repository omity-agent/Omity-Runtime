import type { ModelMessage } from "ai";

import type { ConversationMessage } from "../../../domain/conversation/messages";
import { modelToolOutput } from "../../../domain/conversation/toolResults";
import type { ModelApi } from "../../../domain/settings/adapters";
export function toModelMessages(
  messages: ConversationMessage[],
  api: ModelApi = "completions",
): ModelMessage[] {
  return messages.map((message): ModelMessage => {
    if (message.role === "user") {
      return { content: message.content, role: "user" };
    }
    if (message.role === "assistant") {
      return { content: message.content, role: "assistant" };
    }
    return {
      content: [
        {
          output: modelToolOutput(message.content, api),
          toolCallId: message.toolCallId,
          toolName: message.toolName,
          type: "tool-result",
        },
      ],
      role: "tool",
    };
  });
}
