import { initialAttachmentTexts } from "../../contracts/composition/attachments";
import type { InitialMessagePair, PendingAttachment } from "../../contracts/composition/submission";
import type { SessionDefinition } from "../../domain/session/snapshot";
import type { Settings } from "../../domain/settings/definition";
import type { AgentDatabase } from "../../infrastructure/database/agentDatabase";
import { createSessionStorage } from "../runtime/sessions/persistence";
import { withSavedAttachments } from "./uploads";
export function createSessionWithAttachments(options: {
  settings: Settings;
  database: AgentDatabase;
  sessionId: string;
  tempKey: string;
  workspace: string;
  profiles: string[];
  definition: SessionDefinition;
  history: InitialMessagePair[];
  message: string;
  attachments: PendingAttachment[];
}) {
  return withSavedAttachments(
    options.settings.attachments,
    options.tempKey,
    initialAttachmentTexts(options.history, options.message),
    options.attachments,
    (rewrite) =>
      createSessionStorage(
        options.database,
        options.sessionId,
        options.tempKey,
        options.workspace,
        options.profiles,
        options.history.map(({ assistant, user }) => ({
          assistant: rewrite(assistant),
          user: rewrite(user),
        })),
        rewrite(options.message),
        options.definition,
      ),
  );
}
