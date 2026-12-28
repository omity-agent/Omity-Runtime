import {
  type AssistantMessage,
  type ConversationMessage,
  type ExecutionResult,
  localCalls,
} from "../../domain/conversation/messages";
import type { RunCursor, Transition } from "../../domain/execution/cursor";
import { type OutputSource, readToolOutput } from "../../domain/execution/hookOutputs";
import { agentPlan, toolPlan } from "../../domain/execution/hookPlan";
export function initialCursor(messages: ConversationMessage[], parallel: boolean): RunCursor {
  const last = messages.at(-1);
  if (last && last?.role === "assistant" && localCalls(last).length > 0) {
    return { kind: "hooks", plan: toolPlan(last, parallel) };
  }
  if (last && last?.role === "user" && last.id) {
    return { kind: "hooks", plan: agentPlan("before", [last.id]) };
  }
  return { kind: "model" };
}

export function modelResult(
  response: AssistantMessage,
  parallel: boolean,
  priorOutputs?: OutputSource[],
): Transition {
  const next: RunCursor =
    localCalls(response).length > 0
      ? { kind: "hooks", outputs: priorOutputs, plan: toolPlan(response, parallel) }
      : response.rawFinishReason === "pause_turn"
        ? { kind: "model" }
        : { kind: "hooks", plan: agentPlan("after", [response.id]), outputs: priorOutputs };
  return { messages: [response], next };
}

export function toolResults(
  cursor: Extract<RunCursor, { kind: "tools" }>,
  results: ExecutionResult[],
  position: number | undefined,
): Transition {
  return {
    messages: results.map((result) => result.message),
    next: {
      kind: "hooks",
      outputs:
        position === undefined
          ? undefined
          : [
              ...(cursor.outputs ?? []),
              ...results.map((result, offset) => readToolOutput(result, position + offset)),
            ],
      plan: { ...cursor.plan, hookIndex: 0, stage: "after" },
    },
  };
}
