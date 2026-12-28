import { z } from "zod";

import { localize } from "../../i18n/server";
import {
  type AssistantMessage,
  assistantSchema,
  type ConversationMessage,
  localCalls,
} from "../conversation/messages";
import type { HookWhen } from "../settings/hookPolicy";
const index = z.number().int().nonnegative(),
  id = z.string().min(1),
  agentPlanSchema = z.strictObject({
    hookIndex: index,
    kind: z.literal("agent"),
    sourceIndex: index,
    sources: z.array(id),
    when: z.enum(["before", "after"]),
  });
export const toolPlanSchema = z.strictObject({
  hookIndex: index,
  kind: z.literal("tools"),
  original: z.union([id, assistantSchema.extend({ id })]),
  parallel: z.boolean(),
  replaceMessageId: id.optional(),
  responseEmitted: z.boolean(),
  stage: z.enum(["before", "original", "after"]),
  toolIndex: index,
});
export const hookPlanSchema = z.discriminatedUnion("kind", [agentPlanSchema, toolPlanSchema]);
type AgentHookPlan = z.infer<typeof agentPlanSchema>;
export type ToolHookPlan = z.infer<typeof toolPlanSchema>;
export type HookPlan = z.infer<typeof hookPlanSchema>;
export function agentPlan(when: HookWhen, sources: string[]): AgentHookPlan {
  return { hookIndex: 0, kind: "agent", sourceIndex: 0, sources, when };
}
export function toolPlan(message: AssistantMessage, parallel: boolean): ToolHookPlan {
  const ids = localCalls(message).map((call) => call.toolCallId);
  if (new Set(ids).size !== ids.length) {
    throw new Error(localize("agent:batch.duplicateCallId"));
  }
  return {
    hookIndex: 0,
    kind: "tools",
    original: message.id,
    parallel,
    replaceMessageId: message.id,
    responseEmitted: false,
    stage: "before",
    toolIndex: 0,
  };
}
export function originalResponse(plan: ToolHookPlan, messages: ConversationMessage[]) {
  const message =
    typeof plan.original === "string"
      ? messages.findLast((entry) => entry.id === plan.original)
      : plan.original;
  if (!message || message?.role !== "assistant") {
    throw new Error(localize("hooks:plan.invalid"));
  }
  return message;
}
export function nextToolStage(plan: ToolHookPlan, toolCount: number): ToolHookPlan {
  const { parallel } = plan;
  if (plan.stage === "before") {
    const nextIndex = plan.toolIndex + 1;
    return parallel && nextIndex < toolCount
      ? { ...plan, hookIndex: 0, toolIndex: nextIndex }
      : { ...plan, hookIndex: 0, stage: "original", toolIndex: parallel ? 0 : plan.toolIndex };
  }
  if (plan.stage !== "after") {
    throw new Error(localize("hooks:plan.originalExecutionCannotBeSkipped"));
  }
  return parallel
    ? { ...plan, hookIndex: 0, toolIndex: plan.toolIndex + 1 }
    : { ...plan, hookIndex: 0, stage: "before", toolIndex: plan.toolIndex + 1 };
}
