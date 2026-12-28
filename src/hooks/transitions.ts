import {
  type AssistantMessage,
  assistantMessage,
  type ConversationMessage,
  isLocalCall,
  localCalls,
} from "../agent/messages/conversation";
import type { ExecutionResult } from "../agent/toolExecution";
import { localize } from "../i18n/server";
import type { RunCursor, Transition } from "../runtime/execution/actions";
import type { HookRule } from "../types";
import { type HookPlan, nextToolStage, originalResponse, type ToolHookPlan } from "./plan";
import type { HookRuntime } from "./runtime";
import { readToolOutput, resolveOutputs } from "./storage/outputs";

export function advanceHooks(
  cursor: Extract<RunCursor, { kind: "hooks" }>,
  messages: ConversationMessage[],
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
      const call = original && localCalls(original)[plan.toolIndex];
      if (!original || !call) {
        return { next: { kind: "model", outputs } };
      }
      if (plan.stage === "original") {
        return prepareBatch(plan, original, outputs);
      }
      rule = hooks.ruleAt(call.toolName, plan.stage, plan.hookIndex);
      if (!rule) {
        plan = nextToolStage(plan, localCalls(original).length);
        continue;
      }
      sourceId = call.toolCallId;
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
  original: AssistantMessage,
  outputs: RunCursor["outputs"],
): Transition {
  const all = localCalls(original),
    calls = plan.parallel ? all : [all[plan.toolIndex]!],
    intact = calls.length === all.length && plan.replaceMessageId !== undefined,
    nextPlan = {
      ...plan,
      original: intact ? plan.original : original,
      replaceMessageId: undefined,
      responseEmitted: true,
    };
  return {
    messages: intact
      ? undefined
      : [
          {
            ...assistantMessage(
              original.content.filter((part) =>
                isLocalCall(part) ? calls.includes(part) : !plan.responseEmitted,
              ),
              plan.replaceMessageId,
            ),
            ...(plan.responseEmitted
              ? {}
              : { rawFinishReason: original.rawFinishReason, usage: original.usage }),
          },
        ],
    next: { kind: "tools", outputs, plan: nextPlan },
  };
}

export function hookResult(
  cursor: Extract<RunCursor, { kind: "hook" }>,
  output: ExecutionResult,
  messages: ConversationMessage[],
): Transition {
  const { plan, mode, call } = cursor,
    takeover = mode === "takeover",
    replace = takeover && plan.kind === "tools" && plan.replaceMessageId;
  return {
    messages: takeover
      ? [assistantMessage([call], replace || undefined), output.message]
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
            original: originalResponse(plan, messages),
            replaceMessageId: undefined,
          }
        : plan,
    },
  };
}
