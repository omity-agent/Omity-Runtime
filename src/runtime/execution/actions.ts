import { z } from "zod";

import {
  type AssistantMessage,
  type ConversationMessage,
  localCalls,
  toolCallSchema,
} from "../../agent/messages/conversation";
import type { ExecutionResult } from "../../agent/toolExecution";
import { agentPlan, hookPlanSchema, toolPlan, toolPlanSchema } from "../../hooks/plan";
import { type OutputSource, readToolOutput } from "../../hooks/storage/outputs";
const outputs = z
  .array(
    z.union([
      z.strictObject({
        position: z.number().int().nonnegative(),
        structuredOutput: z.unknown().optional(),
      }),
      z.strictObject({ output: z.unknown(), structuredOutput: z.unknown().optional() }),
    ]),
  )
  .optional();
export const runCursorSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("model"), outputs }),
  z.strictObject({ kind: z.literal("hooks"), outputs, plan: hookPlanSchema }),
  z.strictObject({
    call: toolCallSchema,
    kind: z.literal("hook"),
    mode: z.enum(["silent", "takeover"]),
    outputs,
    plan: hookPlanSchema,
  }),
  z.strictObject({ kind: z.literal("tools"), outputs, plan: toolPlanSchema }),
  z.strictObject({ finalMessageId: z.string().min(1), kind: z.literal("done"), outputs }),
]);
export type RunCursor = z.infer<typeof runCursorSchema>;
export interface Transition {
  next: RunCursor;
  messages?: ConversationMessage[];
}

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
