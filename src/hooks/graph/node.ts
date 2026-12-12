import type { ToolCall, ToolMessage } from "@langchain/core/messages";
import { END, type LangGraphRunnableConfig } from "@langchain/langgraph";

import { localize } from "../../i18n/server";
import type { HookRule } from "../../types";
import {
  agentPlan,
  finishAwaited,
  type HookPlan,
  type HookState,
  nextToolStage,
  requireCallId,
  restoreOriginal,
} from "../plan";
import type { HookRuntime } from "../runtime";
import { command, finishAgent, hookCommand, modelNode, originalToolsCommand } from "./commands";
type ConsumeHook = (hookId: string, limit: number) => Promise<boolean>;
type InvokeTool = (call: ToolCall, mode: HookRule["mode"]) => Promise<ToolMessage>;
interface HookNodeOptions {
  parallelToolCalls: boolean;
}
export function createHookNode(
  hooks: HookRuntime,
  consumeHook: ConsumeHook,
  invokeTool: InvokeTool,
  options: HookNodeOptions,
) {
  return async (state: HookState, config: LangGraphRunnableConfig) => {
    const threadId = requireThreadId(config.configurable);
    let plan = initialPlan(state),
      outputs = state.hookPlan ? state.hookToolOutputs : [],
      clearPending = !state.hookPlan && state.hookPendingUserIds.length > 0;
    if (plan?.kind === "agent" && plan.when === "after" && state.hookPendingUserIds.length > 0) {
      plan = agentPlan("before", state.hookPendingUserIds);
      clearPending = true;
    }
    if (!plan) {
      return command(null, modelNode, clearPending, outputs);
    }
    if (plan.kind === "done") {
      return command(plan, END, clearPending, outputs);
    }
    if (plan.kind === "tools") {
      const { plan: advancedPlan, outputs: completedOutputs } = finishAwaited(plan, state.messages);
      plan = advancedPlan;
      if (completedOutputs) {
        outputs = [...outputs, ...completedOutputs];
      }
    }
    const original = plan.kind === "tools" ? restoreOriginal(plan.original) : undefined;
    for (;;) {
      let rule: HookRule | undefined, sourceId: string;
      if (plan.kind === "agent") {
        const source = plan.sources[plan.sourceIndex];
        if (!source) {
          return finishAgent(plan, clearPending, outputs);
        }
        rule = hooks.ruleAt("agent", plan.when, plan.hookIndex);
        if (!rule) {
          plan = { ...plan, hookIndex: 0, sourceIndex: plan.sourceIndex + 1 };
          continue;
        }
        sourceId = source;
      } else {
        const call = original?.tool_calls?.[plan.toolIndex];
        if (!original || !call) {
          return command(null, modelNode, clearPending, outputs);
        }
        if (plan.stage === "original") {
          const calls = options.parallelToolCalls ? (original.tool_calls ?? []) : [call];
          return originalToolsCommand(plan, original, calls, outputs);
        }
        rule = hooks.ruleAt(call.name, plan.stage, plan.hookIndex);
        if (!rule) {
          plan = nextToolStage(plan, original.tool_calls?.length ?? 0, options.parallelToolCalls);
          continue;
        }
        sourceId = requireCallId(call);
      }
      const { mode } = rule,
        result = await hooks.execute(rule, sourceId, threadId, {
          consume: consumeHook,
          invoke: (call) => invokeTool(call, mode),
          toolOutputs: outputs,
        });
      plan = { ...plan, hookIndex: plan.hookIndex + 1 };
      if (result) {
        return hookCommand(plan, rule, result, clearPending, outputs);
      }
    }
  };
}
function initialPlan(state: HookState): HookPlan | null {
  return (
    state.hookPlan ??
    (state.hookPendingUserIds.length > 0 ? agentPlan("before", state.hookPendingUserIds) : null)
  );
}
function requireThreadId(configurable: Record<string, unknown> | undefined) {
  const threadId = configurable?.["thread_id"];
  if (typeof threadId !== "string" || !threadId) {
    throw new Error(localize("hooks:graph.threadIdMissing"));
  }
  return threadId;
}
