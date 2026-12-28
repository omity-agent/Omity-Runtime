import { z } from "zod";

import { sessionStatusSchema } from "../domain/session/control";
import { askUserRequestSchema } from "../domain/session/questionnaire";
import { errorDetailsSchema } from "../failures/details";
export const revisionHeaderSchema = z
  .string()
  .regex(/^(?:0|[1-9]\d*)$/u)
  .pipe(z.coerce.number<string>().int());
const stateCursor = z.tuple([z.uuidv4(), revisionHeaderSchema.pipe(z.int().positive())]);
export const stateIdSchema = z
  .string()
  .refine((id) => stateCursor.safeParse(id.split(":")).success);
export const sessionInfoSchema = z.object({
  askUser: askUserRequestSchema.nullable().optional(),
  createdAt: z.number().int(),
  error: errorDetailsSchema.nullable(),
  id: z.string(),
  parentId: z.string().optional(),
  profile: z.string().min(1).optional(),
  status: sessionStatusSchema,
  stepAvailable: z.boolean(),
  title: z.string(),
  updatedAt: z.number().int(),
  workspace: z.string(),
});
export const sessionsEventSchema = z.object({ sessions: z.array(sessionInfoSchema) });
export const sessionFailureSchema = z.object({
  error: errorDetailsSchema,
  sessionId: z.string().min(1),
});
export const deletedEventSchema = z.object({ sessionId: z.string() });
export const syncEventSchema = z.object({
  transcriptRevision: z.number().int().nonnegative(),
});
export type SyncPoint = z.infer<typeof syncEventSchema>;
export type SessionInfo = z.infer<typeof sessionInfoSchema>;
export type SessionFailure = z.infer<typeof sessionFailureSchema>;
