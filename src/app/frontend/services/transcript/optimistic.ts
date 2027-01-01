import { createShortId } from "../../../../domain/session/shortId";
import { syntheticMessage } from "../../timeline/build/synthetic";
export type OptimisticUser = ReturnType<typeof createOptimisticUser>;
export function createOptimisticUser(content: string) {
  const submissionId = createShortId();
  return {
    ...syntheticMessage("user", content, `optimistic-${submissionId}`),
    createdAt: Date.now(),
    pending: true as const,
    submissionId,
  };
}
