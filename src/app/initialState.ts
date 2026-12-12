import { AIMessage, HumanMessage } from "@langchain/core/messages";

import type { SessionSubmission } from "./attachments/submission";
export type InitialSessionState = Omit<SessionSubmission, "attachments" | "profile" | "workspace">;
export type InitialMessagePair = InitialSessionState["history"][number];
export function initialHistory(history: InitialMessagePair[]) {
  return history.flatMap(({ user, assistant }) => [
    new HumanMessage(user),
    new AIMessage(assistant),
  ]);
}
