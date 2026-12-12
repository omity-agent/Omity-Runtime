import type { FileLinkSet } from "../../../fileLinks/types";
import type {
  DisplayMessage,
  ReasoningTranslation,
  TimelineMessage,
} from "../contracts/projection";
import { displayToolCallKey } from "../tool/correlation";
import { type ToolStates, toolTimelinePart } from "../tool/lifecycle";
import { linksFor } from "./fileLinks";
export function persistedTimelineMessage(
  message: DisplayMessage,
  complete: boolean,
  lifecycle: ToolStates,
  fileLinks: FileLinkSet[],
  reasoningTranslations: ReasoningTranslation[],
): TimelineMessage {
  const contentParts = message.contentParts ?? (message.content.trim() ? [message.content] : []);
  let offset = 0;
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
              ...linksFor(fileLinks, message.sourceId, "reasoning"),
              ...(message.sourceId ? { messageId: message.sourceId } : {}),
              translations: reasoningTranslations.filter(
                (translation) => translation.source === message.reasoning,
              ),
              type: "reasoning",
            } as const,
          ]
        : []),
      ...contentParts.flatMap((content) => {
        const range = { content, offset };
        offset += content.length;
        return content.trim()
          ? [
              {
                content,
                ...linksFor(fileLinks, message.sourceId, "content", range),
                type: "content" as const,
              },
            ]
          : [];
      }),
      ...message.toolCalls.map((call) => ({
        ...toolTimelinePart(call, displayToolCallKey(call), "pending", lifecycle, fileLinks),
        batch: { complete, messageId: message.id },
      })),
    ],
  };
}
