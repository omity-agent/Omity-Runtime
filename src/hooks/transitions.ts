import { AIMessage, type BaseMessage, type ToolMessage } from "@langchain/core/messages";

import { localize } from "../i18n/server";
import type { RunCursor, Transition } from "../runtime/execution/actions";
import type { HookRule } from "../types";
import {
  type HookPlan,
  nextToolStage,
  originalResponse,
  requireCallId,
  type ToolHookPlan,
} from "./plan";
import { partitionToolResponse } from "./responsePartition";
import type { HookRuntime } from "./runtime";
import { readToolOutput, resolveOutputs } from "./storage/outputs";

export function advanceHooks(
  cursor: Extract<RunCursor, { kind: "hooks" }>,
  messages: BaseMessage[],
  hooks: HookRuntime,
  runId: number,
): Transition {
  const { outputs } = cursor;
  let plan: HookPlan = { ...cursor.plan };
  const original = plan.kind === "tools" ? originalResponse(plan, messages) : undefined;
  for (;;) {
    let rule: HookRule | undefined, sourceId: string;
    if (plan.kind === "agent") {
      const source = plan.sources[plan.sourceIndex];
      if (!source) {
        if (plan.when === "before") {
          return { next: { kind: "model", outputs } };
        }
        const finalMessageId = plan.sources.at(-1);
        if (!finalMessageId) {
          throw new Error(localize("hooks:plan.invalid"));
        }
        return { next: { finalMessageId, kind: "done" } };
      }
      rule = hooks.ruleAt("agent", plan.when, plan.hookIndex);
      if (!rule) {
        plan.hookIndex = 0;
        plan.sourceIndex += 1;
        continue;
      }
      sourceId = source;
    } else {
      const call = original?.tool_calls?.[plan.toolIndex];
      if (!original || !call) {
        return { next: { kind: "model", outputs } };
      }
      if (plan.stage === "original") {
        return prepareBatch(plan, original, outputs);
      }
      rule = hooks.ruleAt(call.name, plan.stage, plan.hookIndex);
      if (!rule) {
        plan = nextToolStage(plan, original.tool_calls?.length ?? 0);
        continue;
      }
      sourceId = requireCallId(call);
    }
    const call = hooks.reserve(rule, sourceId, runId, resolveOutputs(outputs ?? [], messages));
    plan.hookIndex += 1;
    if (call) {
      return { next: { call, kind: "hook", mode: rule.mode, outputs, plan } };
    }
  }
}

function prepareBatch(
  plan: ToolHookPlan,
  original: AIMessage,
  outputs: RunCursor["outputs"],
): Transition {
  const all = original.tool_calls!,
    calls = plan.parallel ? all : [all[plan.toolIndex]!],
    intact = calls.length === all.length && plan.replaceMessageId !== undefined,
    nextPlan = {
      ...plan,
      original: intact ? plan.original : original.toDict(),
      replaceMessageId: undefined,
      responseEmitted: true,
    };
  return {
    messages: intact
      ? undefined
      : [
          new AIMessage({
            id: plan.replaceMessageId,
            tool_calls: calls,
            ...partitionToolResponse(original, calls.map(requireCallId), !plan.responseEmitted),
          }),
        ],
    next: { kind: "tools", outputs, plan: nextPlan },
  };
}

export function hookResult(
  cursor: Extract<RunCursor, { kind: "hook" }>,
  output: ToolMessage,
  messages: BaseMessage[],
): Transition {
  const { plan, mode, call } = cursor,
    takeover = mode === "takeover",
    replace = takeover && plan.kind === "tools" && plan.replaceMessageId;
  return {
    messages: takeover
      ? [new AIMessage({ content: "", id: replace || undefined, tool_calls: [call] }), output]
      : undefined,
    next: {
      kind: "hooks",
      outputs: [
        ...(cursor.outputs ?? []),
        readToolOutput(output, takeover ? messages.length + (replace ? 0 : 1) : undefined),
      ],
      plan: replace
        ? {
            ...plan,
            original: originalResponse(plan, messages).toDict(),
            replaceMessageId: undefined,
          }
        : plan,
    },
  };
}
