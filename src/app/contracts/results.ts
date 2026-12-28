import { z } from "zod";

import {
  createAttachmentSettingsSchema,
  frontendSettingsSchema,
} from "../../infrastructure/configuration/settings/fieldSchemas";
import { controlCommandSchema } from "../../types";
import { sessionInfoSchema, stateIdSchema } from "../events/contracts";
export {
  reasoningTranslationSchema as reasoningTranslationResponseSchema,
  transcriptResponseSchema,
} from "../timeline/contracts/records";
const integer = z.number().int(),
  capabilitySchema = z.object({
    description: z.string().optional(),
    enable: z.boolean(),
    id: z.string().min(1),
    name: z.string().min(1).optional(),
  });
export const bootstrapResponseSchema = z.object({
  attachments: createAttachmentSettingsSchema(),
  cwd: z.string(),
  frontend: frontendSettingsSchema,
  profiles: z.object({
    available: z.array(z.string()),
  }),
  sessions: z.array(sessionInfoSchema),
  stateId: stateIdSchema,
});
export const sessionOptionsSchema = z.object({
  builtInTools: z.array(capabilitySchema.omit({ description: true }).required({ name: true })),
  hooks: z.array(capabilitySchema.omit({ name: true })),
  mcpServers: z.array(capabilitySchema.pick({ enable: true, id: true })),
  model: z.string().min(1),
  prompts: z.array(capabilitySchema.pick({ enable: true, id: true })),
  reasoningEffort: z.string().optional(),
  skills: z.array(capabilitySchema.omit({ name: true }).required({ description: true })),
  verbosity: z.string().optional(),
});
export const userMessagesResponseSchema = z.object({
  messages: z.array(z.object({ content: z.string(), createdAt: integer.nonnegative() })),
});
export const predictionsResponseSchema = z.object({
  predictions: z.array(z.string()),
});
export const sessionResponseSchema = z.object({
  session: sessionInfoSchema,
  stateId: stateIdSchema,
});
export const deletedResponseSchema = z.object({ deleted: z.string(), stateId: stateIdSchema });
export const cleanupResponseSchema = z.object({ skipped: z.array(z.string()) });
export const workspaceResponseSchema = z.object({ workspace: z.string().nullable() });
export const draftResponseSchema = z.object({
  content: z.string().nullable(),
  revision: integer.nonnegative(),
});
export const revisionResponseSchema = z.object({ revision: integer.nonnegative() });
export const messageResponseSchema = z.object({ content: z.string(), inputId: integer.positive() });
export const controlResponseSchema = z.object({
  control: controlCommandSchema,
});
export const toolCallResponseSchema = z.object({ toolCallId: z.string() });
export const activatedFileResponseSchema = z.object({ path: z.string() });
export type BootstrapResponse = z.infer<typeof bootstrapResponseSchema>;
export type CapabilityOption = z.infer<typeof capabilitySchema>;
export type SessionOptions = z.infer<typeof sessionOptionsSchema>;
