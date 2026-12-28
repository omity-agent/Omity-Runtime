import type { MessageSubmission } from "../../contracts/composition/submission";
import type { Settings } from "../../domain/settings/definition";
import { withSavedAttachments } from "./uploads";
export function enqueueMessageWithAttachments(
  settings: Settings["attachments"],
  sessionId: string,
  { attachments, content, draftRevision, submissionId }: MessageSubmission,
  submit: (content: string, draftRevision: number, submissionId: string) => Promise<number>,
) {
  return withSavedAttachments(settings, sessionId, [content], attachments, async (rewrite) => {
    const resolved = rewrite(content),
      inputId = await submit(resolved, draftRevision, submissionId);
    return { content: resolved, inputId };
  });
}
