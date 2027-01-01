import { localize } from "../../../i18n/server";
import { assistantMessage, isLocalCall, toolCallSchema } from "../../conversation/messages";
import type { ToolCall } from "../../conversation/messages";
import type { HookRule, HookWhen } from "../../settings/hookPolicy";
import type { RunCursor } from "../cursor";
import type { HookToolOutput } from "../hookOutputs";
import { scheduledBatch } from "../hookPlan";
import type { HookPlanning } from "../runStore";
import type { Transition } from "./transitions";
export interface WorkflowHooks {
  readonly enabled: boolean;
  ruleAt(target: string, when: HookWhen, index: number): HookRule | undefined;
  resolve(rule: HookRule, sourceId: string, runId: number, outputs: HookToolOutput[]): ToolCall;
}

export function advanceHooks(
  cursor: Extract<RunCursor, { kind: "hooks" }>,
  hooks: WorkflowHooks,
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
    if (rule.runLimit === 0 || (rule.runLimit > 0 && !planning.consume(rule.id, rule.runLimit)))
      continue;
    const reserved = hooks.resolve(rule, sourceId, runId, planning.outputs(outputs ?? [])),
      request = rule.mode === "takeover" ? assistantMessage([reserved]) : undefined;
    return {
      messages: request ? [request] : undefined,
      next: {
        kind: "hook",
        call: toolCallSchema.parse(reserved),
        hookId: rule.id,
        mode: rule.mode,
        requestId: request?.id,
        outputs,
        plan,
      },
    };
  }
}
