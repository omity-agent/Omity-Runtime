import type { Database } from "bun:sqlite";

import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { contentToText, messageContentToText } from "../../../../domain/conversation/content";
import { localCalls } from "../../../../domain/conversation/messages";
import { inputPredictions } from "../../schema";
import { sessionDatabase } from "../../sqlite/connection";
import { decodeMessage } from "../transcript/messages/serialization";
interface ContextRow {
  message_json: string;
  source_id: string;
  user_id: string;
  transcript_revision: number;
  user_json: string;
}
const candidatesSchema = z.array(z.string().trim().min(1)).min(1);
export function readPredictionContext(db: Database, sessionId: string) {
  const row = db
    .query<ContextRow, [string]>(
      `SELECT m.source_id,u.source_id as user_id,m.message_json, u.message_json AS user_json, s.transcript_revision
       FROM sessions s JOIN messages m ON m.session_id = s.id
       JOIN messages u ON u.session_id = s.id
         AND u.position = (
           SELECT MAX(position) FROM messages
           WHERE session_id = s.id AND position < m.position
             AND json_extract(message_json, '$.role') = 'user'
         )
       WHERE s.id = ? AND s.control = 'running'
         AND m.position = (SELECT MAX(position) FROM messages WHERE session_id = s.id)
         AND NOT EXISTS (
           SELECT 1 FROM runs WHERE session_id = s.id AND status IN ('pending', 'running', 'paused')
         )`,
    )
    .get(sessionId);
  if (!row) {
    return undefined;
  }
  const message = decodeMessage(row.message_json, row.source_id);
  if (message?.role !== "assistant" || localCalls(message).length > 0) {
    return undefined;
  }
  const assistant = messageContentToText(message);
  return assistant.trim()
    ? {
        assistant,
        revision: row.transcript_revision,
        user: contentToText(decodeMessage(row.user_json, row.user_id).content),
      }
    : undefined;
}
export function readPredictionRecord(db: Database, sessionId: string, revision: number) {
  const row = sessionDatabase(db)
    .select({ candidates: inputPredictions.candidates })
    .from(inputPredictions)
    .where(
      and(
        eq(inputPredictions.sessionId, sessionId),
        eq(inputPredictions.transcriptRevision, revision),
      ),
    )
    .get();
  return row ? candidatesSchema.parse(row.candidates) : undefined;
}
export function writePredictionRecord(
  db: Database,
  sessionId: string,
  revision: number,
  candidates: string[],
) {
  return (
    db.run(
      `INSERT INTO input_predictions (session_id, transcript_revision, candidates_json)
     SELECT id, transcript_revision, ? FROM sessions
     WHERE id = ? AND transcript_revision = ?
     ON CONFLICT(session_id) DO UPDATE SET
       transcript_revision = excluded.transcript_revision,
       candidates_json = excluded.candidates_json`,
      [JSON.stringify(candidatesSchema.parse(candidates)), sessionId, revision],
    ).changes === 1
  );
}
