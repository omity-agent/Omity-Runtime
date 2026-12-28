import { z } from "zod";

import { errorDetailsSchema } from "../../failures/details";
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

export type ModelRetryWarning = z.infer<typeof warningEventSchema>;
