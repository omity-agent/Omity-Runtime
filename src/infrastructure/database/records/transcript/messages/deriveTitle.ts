import type { Database } from "bun:sqlite";

import { z } from "zod";

import { conversationSchema, isLocalCall } from "../../../../../domain/conversation/messages";
import { localize } from "../../../../../i18n/server";
import { cachedQuery } from "../../../sqlite/connection";
export function deriveSessionTitle(db: Database, sessionId: string) {
  const row = cachedQuery<{ message_json: string; call_index: number }>(
    db,
    `WITH completed AS MATERIALIZED (
       SELECT position,
         json_extract(message_json, '$.toolCallId') AS call_id,
         json_extract(message_json, '$.toolName') AS tool_name
       FROM messages
       WHERE session_id = ? AND position IS NOT NULL
         AND json_extract(message_json, '$.role') = 'tool'
         AND json_extract(message_json, '$.builtInTool') = 'update_title'
         AND json_extract(message_json, '$.status') = 'success'
     )
     SELECT request.message_json, CAST(call.key AS INTEGER) AS call_index
     FROM messages request, json_each(request.message_json, '$.content') call
     WHERE request.session_id = ? AND request.position < (SELECT max(position) FROM completed)
       AND json_extract(request.message_json, '$.role') = 'assistant' AND json_extract(call.value,'$.type')='tool-call'
       AND EXISTS (
         SELECT 1 FROM completed result
         WHERE result.position > request.position
           AND result.call_id = json_extract(call.value, '$.toolCallId')
           AND result.tool_name = json_extract(call.value, '$.toolName')
       )
     ORDER BY request.position DESC, CAST(call.key AS INTEGER) DESC LIMIT 1`,
  ).get(sessionId, sessionId);
  if (!row) {
    return sessionId;
  }
  const message = conversationSchema.parse(JSON.parse(row.message_json) as unknown),
    call = message.role === "assistant" ? message.content[row.call_index] : undefined;
  if (!call || !isLocalCall(call)) {
    throw new Error(localize("database:messages.titleCallInvalid", { sessionId }));
  }
  return z
    .string()
    .trim()
    .min(1)
    .parse(typeof call.input === "string" ? call.input : call.input["title"]);
}
