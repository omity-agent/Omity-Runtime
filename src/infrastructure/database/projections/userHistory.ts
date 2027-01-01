import type { Database } from "bun:sqlite";

import { queryAll } from "../sqlite/connection";

const rootSession = `json_extract(definition_json, '$.delegation.parentId') IS NULL`,
  rootMessage = `position IS NOT NULL AND session_id IN (SELECT id FROM sessions WHERE ${rootSession})`;
interface MessageRow {
  created_at: number;
  message_json: string;
  session_id: string;
  source_id: string;
  token_count: number | null;
}

export function userMessageRows(db: Database) {
  return queryAll<Pick<MessageRow, "source_id" | "message_json" | "created_at">>(
    db,
    `SELECT source_id, message_json, created_at
     FROM messages
     WHERE ${rootMessage} AND json_extract(message_json, '$.role') = 'user'
     ORDER BY created_at, id`,
  );
}

export function predictionHistory(db: Database) {
  const messages = queryAll<MessageRow>(
      db,
      `SELECT session_id, source_id, message_json, created_at, token_count
     FROM messages
     WHERE ${rootMessage}
     ORDER BY session_id, position`,
    ),
    sessionUpdates = queryAll<{ updated_at: number }>(
      db,
      `SELECT MAX(
          s.updated_at,
          COALESCE(
            (SELECT MAX(m.created_at) FROM messages m
             WHERE m.session_id = s.id AND m.position IS NOT NULL),
            s.updated_at
          )
        ) AS updated_at
       FROM sessions s WHERE ${rootSession}`,
    ).map(({ updated_at }) => updated_at);
  return { messages, sessionUpdates };
}
