import type { InitialMessagePair } from "../contracts/composition/submission";
import { assistantMessage, userMessage } from "../domain/conversation/messages";
export function initialHistory(history: InitialMessagePair[]) {
  return history.flatMap(({ user, assistant }) => [userMessage(user), assistantMessage(assistant)]);
}
