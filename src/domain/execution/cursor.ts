import { z } from "zod";

import { type ConversationMessage, toolCallSchema } from "../conversation/messages";
import { hookPlanSchema, toolPlanSchema } from "./hookPlan";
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

export interface ProgressUpdate {
  runId: number;
  version: number;
  next: RunCursor;
}

export interface MessageDelta {
  position: number;
  previous: ConversationMessage[];
}
