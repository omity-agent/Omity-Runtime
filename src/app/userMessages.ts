import type { Database } from "bun:sqlite";

import { contentToText } from "../domain/conversation/content";
import { userMessageRows } from "../infrastructure/database/projections/userHistory";
import { decodeMessage } from "../infrastructure/database/records/transcript/messages/serialization";
export class UserMessageHistory {
  private snapshot?: ReturnType<typeof loadUserMessages>;
  constructor(private readonly db: Database) {}
  read() {
    this.snapshot ??= loadUserMessages(this.db);
    return this.snapshot;
  }
  invalidate() {
    this.snapshot = undefined;
  }
}
function loadUserMessages(db: Database) {
  return userMessageRows(db).map((row) => {
    const message = decodeMessage(row.message_json, row.source_id);
    return { content: contentToText(message.content), createdAt: row.created_at };
  });
}
