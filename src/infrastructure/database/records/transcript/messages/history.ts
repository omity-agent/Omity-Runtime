import type { Database } from "bun:sqlite";

import { type ConversationMessage } from "../../../../../domain/conversation/messages";
import { userAnchor } from "../../../../../domain/execution/workflow/anchors";
import { inputMessage } from "../../../../../domain/execution/workflow/transitions";
import type { QueuedInput } from "../../../../../domain/session/control";
import { localize } from "../../../../../i18n/server";
import { transcriptMessageRows } from "../../../projections/transcriptRows";
import { forkAnchors } from "../../../schema";
import { sessionDatabase } from "../../../sqlite/connection";
import { readHookUsage } from "../../execution/hookUsage";
import { requireSessionRecord } from "../../session/metadata";
import { decodeMessage, messageInsert } from "./serialization";
import { messageMutations } from "./writing";
export function insertUserMessage(db: Database, sessionId: string, item: QueuedInput) {
  const position = nextPosition(db, sessionId),
    id = storeMessage(db, sessionId, inputMessage(sessionId, item), position, item.id);
  return { id, position };
}
export function messageInputId(sessionId: string, message: ConversationMessage) {
  if (message.role !== "user" || !message.id?.startsWith("input:")) {
    return undefined;
  }
  const prefix = `input:${sessionId}:`;
  if (!message.id.startsWith(prefix)) {
    throw new Error(
      localize("database:messages.foreignUserMessage", {
        messageId: message.id,
      }),
    );
  }
  const inputId = Number(message.id.slice(prefix.length));
  if (!Number.isSafeInteger(inputId) || inputId <= 0) {
    throw new Error(
      localize("database:messages.queueIdInvalid", {
        messageId: message.id,
      }),
    );
  }
  return inputId;
}
export function loadMessages(db: Database, sessionId: string): ConversationMessage[] {
  requireSessionRecord(db, sessionId);
  return transcriptMessageRows(db, sessionId).map((row) =>
    decodeMessage(row.messageJson, row.sourceId),
  );
}
export function storeMessage(
  db: Database,
  sessionId: string,
  message: ConversationMessage,
  position?: number,
  inputId?: number,
  createdAt?: number,
) {
  return storePreparedMessage(db, sessionId, messageInsert(message), position, inputId, createdAt);
}
export function storePreparedMessage(
  db: Database,
  sessionId: string,
  item: ReturnType<typeof messageInsert>,
  position?: number,
  inputId?: number,
  createdAt?: number,
) {
  const row = messageMutations(db).store.get({
    ...item,
    createdAt: createdAt ?? null,
    inputId: inputId ?? null,
    position: position ?? null,
    sessionId,
  });
  if (inputId !== undefined) {
    messageMutations(db).consume.run({ inputId, sessionId });
  }
  if (item.tokenCount !== null) {
    sessionDatabase(db)
      .insert(forkAnchors)
      .values({
        messageId: row.id,
        usage: readHookUsage(db, sessionId),
        ...userAnchor(),
      })
      .onConflictDoNothing()
      .run();
  }
  return row.id;
}
export function nextPosition(db: Database, sessionId: string) {
  const position = Number(messageMutations(db).nextPosition.get({ sessionId })?.position);
  if (!Number.isSafeInteger(position) || position < 0) {
    throw new Error(localize("database:messages.positionUnavailable"));
  }
  return position;
}
