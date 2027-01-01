import { z } from "zod";

import { controlCommandSchema } from "../domain/session/control";
import { settingsProfileNameSchema } from "../domain/settings/profileNames";
import { fileLinkActionSchema } from "./fileLinks";
export const composerDraftBody = z.strictObject({
  content: z.string(),
  revision: z.number().int().positive(),
});
export const controlBody = z.strictObject({ control: controlCommandSchema });
export const profileBody = z.strictObject({ profile: settingsProfileNameSchema.optional() });
export const cancelToolBody = z.strictObject({ toolCallId: z.string().min(1).max(1024) });
export const answerToolBody = cancelToolBody.extend({ answer: z.unknown() });
export const fileLinkProbeBody = z.strictObject({ text: z.string().min(1) });
export const fileLinkActionBody = z.strictObject({
  action: fileLinkActionSchema,
  path: z.string().min(1).max(32_767),
});
const forkId = z.number().int().positive();
export const forkMaterializationBody = z.union([
  z.strictObject({ messageId: forkId, side: z.enum(["before", "after"]) }),
  z.strictObject({ inputId: forkId, side: z.literal("before") }),
]);
export type ForkPoint = z.infer<typeof forkMaterializationBody>;
export const reasoningTranslationBody = z.strictObject({
  messageId: z.string().min(1).max(1024),
  source: z.string().min(1),
  targetLanguage: z.string().min(1).max(255),
  translated: z.string().min(1),
});
