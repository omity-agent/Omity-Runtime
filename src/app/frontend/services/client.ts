import type { ForkPoint } from "../../../contracts/commands";
import {
  type InitialSessionState,
  type PendingAttachment,
  submissionForm,
} from "../../../contracts/composition/submission";
import {
  activatedFileResponseSchema,
  type BootstrapResponse,
  bootstrapResponseSchema,
  cleanupResponseSchema,
  controlResponseSchema,
  deletedResponseSchema,
  draftResponseSchema,
  messageResponseSchema,
  predictionsResponseSchema,
  reasoningTranslationResponseSchema,
  revisionResponseSchema,
  sessionResponseSchema,
  toolCallResponseSchema,
  transcriptResponseSchema,
  userMessagesResponseSchema,
  workspaceResponseSchema,
} from "../../../contracts/results";
import { transcriptBaseHeader } from "../../../contracts/transcript/records";
import type { ControlCommand } from "../../../domain/session/control";
import type { FileLinkAction } from "../../../fileLinks/types";
import type { ReasoningTranslation } from "../timeline";
import { apiPath, request } from "./httpTransport";
export type { SessionInfo } from "../../../contracts/events";
export type FrontendSettings = BootstrapResponse["frontend"];
const composerPath = "/api/sessions/:sessionId/composer-draft",
  preparationPath = "/api/session-preparation";

export async function bootstrap(signal?: AbortSignal) {
  return request("/api/bootstrap", bootstrapResponseSchema, { method: "GET", signal });
}
export async function loadUserMessages(signal?: AbortSignal) {
  return request("/api/user-messages", userMessagesResponseSchema, { method: "GET", signal });
}
export async function createSession(
  workspace: string,
  profile: string | undefined,
  initialState: InitialSessionState,
  attachments: PendingAttachment[],
) {
  return request("/api/sessions", sessionResponseSchema, {
    body: submissionForm({ ...initialState, profile, workspace }, attachments),
    method: "POST",
  });
}
export async function deleteSession(sessionId: string) {
  return request("/api/sessions/:sessionId", deletedResponseSchema, {
    method: "DELETE",
    sessionId,
  });
}
export async function setSessionProfile(sessionId: string, profile?: string) {
  return request("/api/sessions/:sessionId/profile", sessionResponseSchema, {
    body: { profile },
    method: "PUT",
    sessionId,
  });
}
export async function clearTemporaryFiles(sessionId: string) {
  return request("/api/sessions/:sessionId/temporary-files", cleanupResponseSchema, {
    method: "DELETE",
    sessionId,
  });
}
export async function pickWorkspacePath() {
  const result = await request("/api/workspace-picker", workspaceResponseSchema, {
    method: "POST",
  });
  return result.workspace;
}
export async function loadTranscript(sessionId: string, signal?: AbortSignal, base?: number) {
  return request("/api/sessions/:sessionId/transcript", transcriptResponseSchema, {
    headers: base === undefined ? undefined : { [transcriptBaseHeader]: base.toString() },
    method: "GET",
    sessionId,
    signal,
  });
}
export async function loadPredictions(sessionId: string, signal?: AbortSignal) {
  return request("/api/sessions/:sessionId/predictions", predictionsResponseSchema, {
    method: "GET",
    sessionId,
    signal,
  });
}
export async function activateFileLink(sessionId: string, path: string, action: FileLinkAction) {
  return request("/api/sessions/:sessionId/file-links/activate", activatedFileResponseSchema, {
    body: { action, path },
    method: "POST",
    sessionId,
  });
}
export function contentEvents(sessionId: string) {
  return new EventSource(apiPath("/api/sessions/:sessionId/events/content", sessionId));
}
export function stateEvents() {
  return new EventSource(apiPath("/api/events/state"));
}
export async function loadComposerDraft(sessionId: string) {
  return request(composerPath, draftResponseSchema, { method: "GET", sessionId });
}
export async function saveComposerDraft(sessionId: string, content: string, revision: number) {
  return request(composerPath, revisionResponseSchema, {
    body: { content, revision },
    method: "PUT",
    sessionId,
  });
}
export async function loadPreparationDraft() {
  return request(preparationPath, draftResponseSchema, { method: "GET" });
}
export async function savePreparationDraft(content: string, revision: number) {
  return request(preparationPath, revisionResponseSchema, {
    body: { content, revision },
    method: "PUT",
  });
}
function beaconDraft(url: string, content: string, revision: number) {
  const body = new Blob([JSON.stringify({ content, revision })], { type: "application/json" });
  return navigator.sendBeacon(url, body);
}
export function beaconPreparationDraft(content: string, revision: number) {
  return beaconDraft(apiPath(preparationPath), content, revision);
}
export function beaconComposerDraft(sessionId: string, content: string, revision: number) {
  return beaconDraft(apiPath(composerPath, sessionId), content, revision);
}
export async function saveReasoningTranslation(
  sessionId: string,
  translation: ReasoningTranslation,
) {
  return request(
    "/api/sessions/:sessionId/reasoning-translation",
    reasoningTranslationResponseSchema,
    {
      body: translation,
      method: "PUT",
      sessionId,
    },
  );
}
export async function sendMessage(
  sessionId: string,
  content: string,
  draftRevision: number,
  submissionId: string,
  attachments: PendingAttachment[],
) {
  return request("/api/sessions/:sessionId/messages", messageResponseSchema, {
    body: submissionForm({ content, draftRevision, submissionId }, attachments),
    method: "POST",
    sessionId,
  });
}
export async function setControl(sessionId: string, control: ControlCommand) {
  return request("/api/sessions/:sessionId/control", controlResponseSchema, {
    body: { control },
    method: "POST",
    sessionId,
  });
}
export async function cancelTool(sessionId: string, toolCallId: string) {
  return request("/api/sessions/:sessionId/tools/cancel", toolCallResponseSchema, {
    body: { toolCallId },
    method: "POST",
    sessionId,
  });
}
export async function answerTool(sessionId: string, toolCallId: string, answer: unknown) {
  return request("/api/sessions/:sessionId/tools/answer", toolCallResponseSchema, {
    body: { answer, toolCallId },
    method: "POST",
    sessionId,
  });
}
export async function materializeFork(sessionId: string, point: ForkPoint) {
  return request("/api/sessions/:sessionId/fork/materialize", sessionResponseSchema, {
    body: point,
    method: "POST",
    sessionId,
  });
}
