import { limitAsync } from "es-toolkit";

import { type FileLinkAction, filePathMatchSchema } from "../../../../contracts/fileLinks";
import { activatedFileResponseSchema } from "../../../../contracts/results";
import { transcriptWindow } from "../../presentation/preferences";
import { request } from "../../services/httpTransport";

const matchesSchema = filePathMatchSchema.array();
export const probeFileLinks = limitAsync(
  async (sessionId: string, text: string, signal: AbortSignal) => {
    signal.throwIfAborted();
    return request("/api/sessions/:sessionId/file-links/probe", matchesSchema, {
      body: { text },
      method: "POST",
      sessionId,
      signal,
    });
  },
  transcriptWindow.maxConcurrentLinkRequests,
);
export function activateFileLink(sessionId: string, path: string, action: FileLinkAction) {
  return request("/api/sessions/:sessionId/file-links/activate", activatedFileResponseSchema, {
    body: { action, path },
    method: "POST",
    sessionId,
  });
}
