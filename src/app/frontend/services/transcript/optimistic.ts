import { createShortId } from "../../../../domain/session/shortId";
import type { TimelineMessage } from "../../timeline";
export interface OptimisticUser {
  content: string;
  createdAt: number;
  key: string;
  submissionId: string;
}
export function createOptimisticUser(content: string): OptimisticUser {
  return {
    content,
    createdAt: Date.now(),
    key: `optimistic-${createShortId()}`,
    submissionId: createShortId(),
  };
}
export function optimisticTimelineMessage(user: OptimisticUser): TimelineMessage {
  return {
    content: user.content,
    createdAt: user.createdAt,
    id: -1,
    key: user.key,
    optimistic: true,
    parts: [{ content: user.content, type: "content" }],
    pending: true,
    role: "user",
  };
}
