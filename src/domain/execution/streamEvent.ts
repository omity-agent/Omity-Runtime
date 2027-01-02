import { z } from "zod";

import { toolOutputSnapshotSchema } from "../conversation/toolContent";
const streamEventBaseSchema = z.object({
  id: z.number().int().positive(),
  inputId: z.number().int().positive(),
  messageId: z.string().min(1),
  partId: z.string().min(1),
});
export const streamEventSchema = z.discriminatedUnion("kind", [
  streamEventBaseSchema.extend({
    kind: z.literal("assistant_reasoning_delta"),
    value: z.string(),
  }),
  streamEventBaseSchema.extend({
    kind: z.literal("assistant_text_delta"),
    value: z.string(),
  }),
  streamEventBaseSchema.extend({
    kind: z.literal("tool_call_delta"),
    value: z.object({
      argumentsDelta: z.string().optional(),
      argumentsText: z.string().optional(),
      freeform: z.boolean().optional(),
      idDelta: z.string().optional(),
      index: z.number().int().nonnegative(),
      inputComplete: z.literal(true).optional(),
      nameDelta: z.string().optional(),
      providerExecuted: z.literal(true).optional(),
    }),
  }),
  streamEventBaseSchema.extend({
    kind: z.literal("tool_finished"),
    value: z.object({
      callId: z.string().min(1),
      output: toolOutputSnapshotSchema,
    }),
  }),
  streamEventBaseSchema.extend({
    kind: z.literal("tool_started"),
    value: z.string().min(1),
  }),
  streamEventBaseSchema.extend({
    kind: z.literal("user_appended"),
    partId: z.literal("user"),
    value: z.null(),
  }),
]);
export type StreamEvent = z.infer<typeof streamEventSchema>;
export type StreamEventKind = StreamEvent["kind"];
export type StreamEventDraft = {
  [Kind in StreamEventKind]: Omit<Extract<StreamEvent, { kind: Kind }>, "id">;
}[StreamEventKind];
type TextKind = "assistant_text_delta" | "assistant_reasoning_delta";
export type TextStreamEventDraft = Extract<StreamEventDraft, { kind: TextKind }>;
