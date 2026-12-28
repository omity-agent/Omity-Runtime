import type { Database } from "bun:sqlite";

import { type ConversationMessage } from "../../../domain/conversation/messages";
import { enqueueInputRecord } from "../records/execution/queue/admission";
import { requireSessionRecord, touchSessionRecord } from "../records/session/metadata";
import { prepareMessageSync } from "../records/transcript/messages/sync";
import { runTransaction } from "../sqlite/connection";
export function initializeConversation(
  db: Database,
  sessionId: string,
  history: ConversationMessage[],
  pendingUser: string,
) {
  requireSessionRecord(db, sessionId);
  return runTransaction(db, () => {
    prepareMessageSync(db, sessionId, history).commit();
    const inputId = enqueueInputRecord(db, sessionId, pendingUser);
    touchSessionRecord(db, sessionId, 0);
    return inputId;
  });
}
