import { z } from "zod";

import { settingsProfileNameSchema } from "../../domain/settings/profileNames";
import { promptSelectionSchema } from "../../domain/settings/promptSelection";
export interface PendingAttachment {
  id: string;
  file: File;
}

const nonEmptyMessage = z.string().refine((value) => value.trim().length > 0),
  initialPair = z.strictObject({ assistant: nonEmptyMessage, user: nonEmptyMessage });
export const messageSubmissionSchema = z.strictObject({
  content: nonEmptyMessage,
  draftRevision: z.number().int().nonnegative(),
  submissionId: z.string().regex(/^[0-9a-z]{8}$/u),
});
export const sessionSubmissionSchema = z.strictObject({
  builtInOverrides: z.record(z.string().min(1), z.boolean()).optional(),
  draftRevision: z.number().int().positive().optional(),
  history: z.array(initialPair),
  hookOverrides: z.record(z.string().min(1), z.boolean()).optional(),
  mcpOverrides: z.record(z.string().min(1), z.boolean()).optional(),
  message: nonEmptyMessage,
  model: z.string().trim().min(1).optional(),
  profile: settingsProfileNameSchema.optional(),
  promptSelection: promptSelectionSchema.optional(),
  reasoningEffort: z.string().trim().optional(),
  verbosity: z.string().trim().optional(),
  workspace: z.string().trim().min(1).max(32_767),
});
export type MessageSubmission = z.infer<typeof messageSubmissionSchema> & {
  attachments: PendingAttachment[];
};
export type SessionSubmission = z.infer<typeof sessionSubmissionSchema> & {
  attachments: PendingAttachment[];
};
export function submissionForm(
  submission: Omit<MessageSubmission, "attachments"> | Omit<SessionSubmission, "attachments">,
  attachments: PendingAttachment[],
) {
  const body = new FormData();
  body.set("submission", JSON.stringify(submission));
  for (const { id, file } of attachments) {
    body.append(`file:${id}`, file);
  }
  return body;
}

export type InitialSessionState = Omit<SessionSubmission, "attachments" | "profile" | "workspace">;
export type InitialMessagePair = InitialSessionState["history"][number];
