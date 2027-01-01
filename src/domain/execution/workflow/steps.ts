import { z } from "zod";

import { assistantSchema, type ToolCall, toolSchema } from "../../conversation/messages";

const id = z.string().min(1);
const scheduledResponseSchema = z.strictObject({
  response: assistantSchema.extend({ id }),
  batches: z.array(z.array(z.int().nonnegative()).min(1)),
});
export type ScheduledResponse = z.infer<typeof scheduledResponseSchema>;
export const outcomeSchema = z.union([
  scheduledResponseSchema,
  z.strictObject({ message: toolSchema.extend({ id }), structuredOutput: z.unknown().optional() }),
]);
export type Outcome = z.infer<typeof outcomeSchema>;
export interface WorkflowKey {
  sessionId: string;
  runId: number;
  version: number;
}
export interface StepKey extends WorkflowKey {
  slot: string;
}
export interface StepRequest {
  kind: "model" | "hook" | "tool";
  call?: ToolCall;
  hookId?: string;
  contextSize: number;
}
export interface StepLease extends StepKey {
  attempt: string;
  completed?: Outcome;
}
export interface StepStore {
  hasStepOutcome(key: StepKey): boolean;
  claimStep(key: StepKey, request: StepRequest): StepLease;
  completeStep(lease: StepLease, outcome: Outcome, visible: boolean): void;
}
