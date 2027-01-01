import {
  assistantMessage,
  type ExecutionResult,
  isLocalCall,
  toolCallSchema,
} from "../domain/conversation/messages";
import type { RunCursor, Transition } from "../domain/execution/cursor";
import { scheduledBatch } from "../domain/execution/hookPlan";
import type { HookPlanning } from "../domain/execution/runStore";
import { localize } from "../i18n/server";
import type { HookRuntime } from "./runtime";

export function advanceHooks(
  cursor: Extract<RunCursor, { kind: "hooks" }>,
  hooks: HookRuntime,
  runId: number,
  planning: HookPlanning,
): Transition {
  const { outputs } = cursor,
    plan = { ...cursor.plan },
    schedule = plan.kind === "tools" ? planning.schedule(plan.modelId) : undefined;
  let batch =
    plan.kind === "tools" && schedule ? scheduledBatch(schedule, plan.batchIndex) : undefined;
  for (;;) {
    const call = batch?.calls[plan.sourceIndex],
      sourceId = plan.kind === "agent" ? plan.sources[plan.sourceIndex] : call?.toolCallId;
    if (!sourceId) {
      if (plan.kind === "agent") {
        if (plan.when === "before") return { next: { kind: "model", outputs } };
        if (plan.reply === undefined) throw new Error(localize("hooks:plan.invalid"));
        return { next: { kind: "done", reply: plan.reply } };
      }
      if (!batch || !schedule) throw new Error(localize("hooks:plan.invalid"));
      if (plan.when === "before") {
        const { calls } = batch,
          { response } = schedule,
          request =
            plan.batchIndex === 0
              ? {
                  ...response,
                  content: response.content.filter(
                    (part) => !isLocalCall(part) || calls.includes(part),
                  ),
                }
              : assistantMessage(calls);
        return {
          messages: [request],
          next: {
            kind: "tools",
            requestId: request.id,
            calls: calls.map((item) => toolCallSchema.parse(item)),
            outputs,
            plan,
          },
        };
      }
      if (batch.last) return { next: { kind: "model", outputs } };
      plan.batchIndex += 1;
      batch = scheduledBatch(schedule, plan.batchIndex);
      plan.when = "before";
      plan.sourceIndex = 0;
      continue;
    }
    const rule = hooks.ruleAt(call?.toolName ?? "agent", plan.when, plan.hookIndex);
    if (!rule) {
      plan.sourceIndex += 1;
      plan.hookIndex = 0;
      continue;
    }
    plan.hookIndex += 1;
    const reserved = hooks.reserve(
      planning,
      rule,
      sourceId,
      runId,
      planning.outputs(outputs ?? []),
    );
    if (reserved) {
      const request = rule.mode === "takeover" ? assistantMessage([reserved]) : undefined;
      return {
        messages: request ? [request] : undefined,
        next: {
          kind: "hook",
          call: reserved,
          hookId: rule.id,
          mode: rule.mode,
          requestId: request?.id,
          outputs,
          plan,
        },
      };
    }
  }
}
export function hookResult(
  cursor: Extract<RunCursor, { kind: "hook" }>,
  output: ExecutionResult,
): Transition {
  return {
    completedRequestId: cursor.requestId,
    messages: cursor.mode === "takeover" ? [output.message] : undefined,
    next: {
      kind: "hooks",
      outputs: [...(cursor.outputs ?? []), output.message.id],
      plan: cursor.plan,
    },
  };
}
