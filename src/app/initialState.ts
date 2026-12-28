import { assistantMessage, userMessage } from "../agent/messages/conversation";
import type { SessionSubmission } from "./attachments/submission";
export type InitialSessionState = Omit<SessionSubmission, "attachments" | "profile" | "workspace">;
export type InitialMessagePair = InitialSessionState["history"][number];
export function initialHistory(history: InitialMessagePair[]) {
  return history.flatMap(({ user, assistant }) => [userMessage(user), assistantMessage(assistant)]);
}
