import { z } from "zod";

import { errorDetailsSchema } from "../../failures/details";
import { askUserRequestSchema } from "../../infrastructure/toolbox/questionnaire";
import { sessionStatusSchema } from "../../types";
export const stateIdSchema = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}:[1-9]\d*$/iu)
  .refine((id) => Number.isSafeInteger(Number(id.split(":")[1])));
export const sessionInfoSchema = z.object({
  askUser: askUserRequestSchema.nullable().optional(),
  createdAt: z.number().int(),
  error: errorDetailsSchema.nullable(),
  id: z.string(),
  profile: z.string().min(1).optional(),
  status: sessionStatusSchema,
  stepAvailable: z.boolean(),
  title: z.string(),
  updatedAt: z.number().int(),
  workspace: z.string(),
});
export const warningEventSchema = z.object({
  code: z.literal("model_api_unavailable"),
  details: z.object({
    attempt: z.number().int().positive(),
    delayMs: z.number().int().positive(),
    error: errorDetailsSchema,
    inputId: z.number().int().positive(),
    sessionId: z.string().min(1),
  }),
  message: z.string().min(1),
});
export const sessionsEventSchema = z.object({ sessions: z.array(sessionInfoSchema) });
export const sessionFailureSchema = z.object({
  error: errorDetailsSchema,
  sessionId: z.string().min(1),
});
export const deletedEventSchema = z.object({ sessionId: z.string() });
export const syncEventSchema = z.object({
  eventCursor: z.number().int().nonnegative(),
  transcriptRevision: z.number().int().nonnegative(),
});
export type SyncPoint = z.infer<typeof syncEventSchema>;
export type SessionInfo = z.infer<typeof sessionInfoSchema>;
export type SessionFailure = z.infer<typeof sessionFailureSchema>;
export type BrowserWarning = z.infer<typeof warningEventSchema>;
