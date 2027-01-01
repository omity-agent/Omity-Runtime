import { z } from "zod";

import { localize } from "../../i18n/server";
import { type AssistantMessage, isLocalCall } from "../conversation/messages";
import type { HookWhen } from "../settings/hookPolicy";
import type { ScheduledResponse } from "./workflow/steps";

const id = z.string().min(1),
  counters = { hookIndex: z.int().nonnegative(), sourceIndex: z.int().nonnegative() },
  agentPlanSchema = z.strictObject({
    ...counters,
    kind: z.literal("agent"),
    sources: z.array(id).min(1),
    when: z.enum(["before", "after"]),
    reply: z.string().optional(),
  });
export const toolPlanSchema = z.strictObject({
  ...counters,
  kind: z.literal("tools"),
  modelId: id,
  batchIndex: z.int().nonnegative(),
  when: z.enum(["before", "after"]),
});
export const hookPlanSchema = z.discriminatedUnion("kind", [agentPlanSchema, toolPlanSchema]);
export type ToolHookPlan = z.infer<typeof toolPlanSchema>;
export function agentPlan(
  when: HookWhen,
  sources: string[],
  reply?: string,
): z.infer<typeof agentPlanSchema> {
  return { kind: "agent", sources, when, reply, sourceIndex: 0, hookIndex: 0 };
}
export function scheduleResponse(response: AssistantMessage, parallel: boolean): ScheduledResponse {
  const indices: number[] = [],
    ids = new Set<string>();
  for (const [index, part] of response.content.entries()) {
    if (!isLocalCall(part)) continue;
    if (ids.has(part.toolCallId)) throw new Error(localize("agent:batch.duplicateCallId"));
    ids.add(part.toolCallId);
    indices.push(index);
  }
  const batches = parallel && indices.length ? [indices] : indices.map((index) => [index]);
  return { response, batches };
}
export function toolPlan(modelId: string): ToolHookPlan {
  return { modelId, kind: "tools", when: "before", batchIndex: 0, hookIndex: 0, sourceIndex: 0 };
}
export function scheduledBatch(schedule: ScheduledResponse, batchIndex: number) {
  const { response, batches } = schedule,
    indices = batches[batchIndex];
  if (!indices) throw new Error(localize("agent:batch.noPendingToolCalls"));
  const calls = indices.map((index) => {
    const part = response.content[index];
    if (!part || !isLocalCall(part)) throw new Error(localize("hooks:plan.invalid"));
    return part;
  });
  return { calls, last: batchIndex === batches.length - 1 };
}
