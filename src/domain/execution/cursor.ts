import { z } from "zod";

import { type ConversationMessage, toolCallSchema } from "../conversation/messages";
import { hookPlanSchema, toolPlanSchema } from "./hookPlan";
const outputs = z.array(z.string().min(1)).optional();
export const runCursorSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("model"), outputs }),
  z.strictObject({ kind: z.literal("hooks"), outputs, plan: hookPlanSchema }),
  z.strictObject({
    call: toolCallSchema,
    kind: z.literal("hook"),
    hookId: z.string(),
    requestId: z.string().optional(),
    mode: z.enum(["silent", "takeover"]),
    outputs,
    plan: hookPlanSchema,
  }),
  z.strictObject({
    kind: z.literal("tools"),
    requestId: z.string(),
    calls: z.array(toolCallSchema).min(1),
    outputs,
    plan: toolPlanSchema,
  }),
  z.strictObject({ reply: z.string(), kind: z.literal("done"), outputs }),
]);
export type RunCursor = z.infer<typeof runCursorSchema>;
export interface Transition {
  next: RunCursor;
  messages?: ConversationMessage[];
  completedRequestId?: string;
}
export interface ProgressUpdate {
  runId: number;
  version: number;
  next: RunCursor;
}
