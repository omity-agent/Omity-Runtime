import type { Database } from "bun:sqlite";

import type { ConversationMessage } from "../../../../../domain/conversation/messages";
import type { MessageDelta, ProgressUpdate } from "../../../../../domain/execution/cursor";
import { transcriptMessageRows } from "../../../projections/transcriptRows";
import { saveProgress } from "../../execution/runs/progress";
import { clearCompletedCancellations } from "../../execution/toolCancellations";
import { requireSessionRecord, touchSessionRecord } from "../../session/metadata";
import { finishToolStreams } from "../toolCompletion";
import { messageInputId, storeMessage, storePreparedMessage } from "./history";
import { decodeMessage, messageTokenCount, serializeMessage } from "./serialization";
import { messageMutations, pruneUnreferencedMessages } from "./writing";

export function syncHistoryRecord(
  db: Database,
  sessionId: string,
  messages: ConversationMessage[],
  change?: MessageDelta & ProgressUpdate,
) {
  requireSessionRecord(db, sessionId);
  const history = change
      ? applyMessageDelta(db, sessionId, messages, change)
      : syncMessages(db, sessionId, messages),
    completed = change ? history.updated : messages,
    streamsChanged = finishToolStreams(db, sessionId, completed);
  clearCompletedCancellations(db, sessionId, completed);
  if (history.changed || streamsChanged) {
    const usersChanged =
      history.previous.some((message) => message.role === "user") ||
      history.updated.some((message) => message.role === "user");
    touchSessionRecord(db, sessionId, history.changed ? history.position : undefined, usersChanged);
  }
  if (change) {
    saveProgress(db, sessionId, change);
  }
}
export function applyMessageDelta(
  db: Database,
  sessionId: string,
  messages: ConversationMessage[],
  { position, previous }: MessageDelta,
) {
  const updated = messages.slice(position);
  for (const [offset, message] of updated.entries()) {
    storeMessage(db, sessionId, message, position + offset);
  }
  return { changed: true, position, previous, updated };
}
export function syncMessages(db: Database, sessionId: string, messages: ConversationMessage[]) {
  const items = messages.map((message) => ({ message, stored: serializeMessage(message) })),
    existing = transcriptMessageRows(db, sessionId),
    changedAt = firstChangedIndex(existing, items),
    changed = changedAt !== items.length || changedAt !== existing.length;
  if (changed) {
    messageMutations(db).detach.run({ position: changedAt, sessionId });
    for (let position = changedAt; position < items.length; position += 1) {
      const item = items[position]!;
      storePreparedMessage(
        db,
        sessionId,
        { ...item.stored, tokenCount: messageTokenCount(item.message) },
        position,
        messageInputId(sessionId, item.message),
      );
    }
    pruneUnreferencedMessages(db, sessionId);
  }
  return {
    changed,
    position: changedAt,
    previous: existing.slice(changedAt).map((row) => decodeMessage(row.messageJson, row.sourceId)),
    updated: items.slice(changedAt).map((item) => item.message),
  };
}
function firstChangedIndex(
  existing: ReturnType<typeof transcriptMessageRows>,
  incoming: { stored: ReturnType<typeof serializeMessage> }[],
) {
  const length = Math.min(existing.length, incoming.length);
  for (let index = 0; index < length; index += 1) {
    const before = existing[index],
      after = incoming[index]?.stored;
    if (
      !before ||
      before.sourceId !== after?.sourceId ||
      before.messageJson !== after.messageJson
    ) {
      return index;
    }
  }
  return length;
}
