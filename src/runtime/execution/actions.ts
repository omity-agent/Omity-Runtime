import {
  AIMessage,
  type BaseMessage,
  HumanMessage,
  type ToolCall,
  type ToolMessage,
} from "@langchain/core/messages";

import { agentPlan, type HookPlan, type ToolHookPlan, toolPlan } from "../../hooks/plan";
import { type OutputSource, readToolOutput } from "../../hooks/storage/outputs";
import type { HookRule } from "../../types";

export type RunCursor = (
  | { kind: "model" }
  | { kind: "hooks"; plan: HookPlan }
  | { kind: "hook"; plan: HookPlan; call: ToolCall; mode: HookRule["mode"] }
  | { kind: "tools"; plan: ToolHookPlan }
  | { kind: "done"; finalMessageId: string }
) & { outputs?: OutputSource[] };

export interface Transition {
  next: RunCursor;
  messages?: BaseMessage[];
}

export function initialCursor(messages: BaseMessage[], parallel: boolean): RunCursor {
  const last = messages.at(-1);
  if (last && AIMessage.isInstance(last) && last.tool_calls?.length) {
    return { kind: "hooks", plan: toolPlan(last, parallel) };
  }
  if (last && HumanMessage.isInstance(last) && last.id) {
    return { kind: "hooks", plan: agentPlan("before", [last.id]) };
  }
  return { kind: "model" };
}

export function modelResult(
  response: AIMessage,
  parallel: boolean,
  outputs?: OutputSource[],
): Transition {
  const next: RunCursor = response.tool_calls?.length
    ? { kind: "hooks", outputs, plan: toolPlan(response, parallel) }
    : response.response_metadata["rawFinishReason"] === "pause_turn"
      ? { kind: "model" }
      : { kind: "hooks", plan: agentPlan("after", [response.id!]), outputs };
  return { messages: [response], next };
}

export function toolResults(
  cursor: Extract<RunCursor, { kind: "tools" }>,
  messages: ToolMessage[],
  position: number | undefined,
): Transition {
  return {
    messages,
    next: {
      kind: "hooks",
      outputs:
        position === undefined
          ? undefined
          : [
              ...(cursor.outputs ?? []),
              ...messages.map((message, offset) => readToolOutput(message, position + offset)),
            ],
      plan: { ...cursor.plan, hookIndex: 0, stage: "after" },
    },
  };
}
