import type { ModelMessage } from "ai";

import type { ModelApi } from "../../types";
import type { ConversationMessage } from "./conversation";
import { modelToolOutput } from "./toolResults";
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
