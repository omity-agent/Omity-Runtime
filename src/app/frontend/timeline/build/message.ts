import type { DisplayMessage, ReasoningTranslation, TimelineMessage } from "../projection";
import { displayToolCallKey } from "../tool/correlation";
import { type ToolStates, toolTimelinePart } from "../tool/lifecycle";
export function persistedTimelineMessage(
  message: DisplayMessage,
  complete: boolean,
  lifecycle: ToolStates,
  reasoningTranslations: ReasoningTranslation[],
): TimelineMessage {
  const contentParts = message.contentParts ?? (message.content.trim() ? [message.content] : []);
  return {
    content: message.content,
    ...(message.copyContent === undefined ? {} : { copyContent: message.copyContent }),
    createdAt: message.createdAt,
    id: message.id,
    key: `message-${message.id.toString()}`,
    role: message.role,
    ...(message.usage ? { usage: message.usage } : {}),
    parts: [
      ...(message.reasoning.trim()
        ? [
            {
              content: message.reasoning,
              ...(message.sourceId ? { messageId: message.sourceId } : {}),
              translations: reasoningTranslations.filter(
                (translation) => translation.source === message.reasoning,
              ),
              type: "reasoning",
            } as const,
          ]
        : []),
      ...contentParts
        .filter((content) => content.trim())
        .map((content) => ({ content, type: "content" as const })),
      ...message.toolCalls.map((call) => ({
        ...toolTimelinePart(call, displayToolCallKey(call), "pending", lifecycle),
        batch: { complete, messageId: message.id },
      })),
    ],
  };
}
