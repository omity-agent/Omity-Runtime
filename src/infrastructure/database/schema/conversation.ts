import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import type { ConversationEntry } from "../../../domain/conversation/messages";
import type { StreamEvent, StreamEventKind } from "../../../domain/execution/streamEvent";
import { inputs } from "./execution";
import { sessions } from "./session";
const streamEventKinds = [
  "assistant_reasoning_delta",
  "assistant_text_delta",
  "tool_call_delta",
  "tool_finished",
  "tool_started",
  "user_appended",
] as const satisfies readonly StreamEventKind[];
export const messages = sqliteTable(
  "messages",
  {
    createdAt: integer("created_at").notNull(),
    id: integer().primaryKey({ autoIncrement: true }),
    inputId: integer("input_id"),
    message: text("message_json", { mode: "json" }).$type<ConversationEntry>().notNull(),
    position: integer(),
    sessionId: text("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    sourceId: text("source_id").notNull(),
    tokenCount: integer("token_count"),
  },
  (table) => [
    uniqueIndex("messages_source").on(table.sessionId, table.sourceId),
    uniqueIndex("messages_position").on(table.sessionId, table.position),
    uniqueIndex("messages_input").on(table.inputId),
    index("messages_user_history")
      .on(table.createdAt, table.id)
      .where(
        sql`${table.position} IS NOT NULL AND json_extract(${table.message}, '$.role') = 'user'`,
      ),
    index("messages_title_results")
      .on(table.sessionId, table.position)
      .where(
        sql`${table.position} IS NOT NULL AND json_extract(${table.message}, '$.builtInTool') = 'update_title'`,
      ),
    foreignKey({
      columns: [table.sessionId, table.inputId],
      foreignColumns: [inputs.sessionId, inputs.id],
    }),
  ],
);
export const reasoningTranslations = sqliteTable(
  "reasoning_translations",
  {
    messageId: text("message_id").notNull(),
    sessionId: text("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    targetLanguage: text("target_language").notNull(),
    translated: text().notNull(),
  },
  (table) => [
    uniqueIndex("reasoning_translations_identity").on(
      table.sessionId,
      table.messageId,
      table.targetLanguage,
    ),
    foreignKey({
      columns: [table.sessionId, table.messageId],
      foreignColumns: [messages.sessionId, messages.sourceId],
    }).onDelete("cascade"),
  ],
);
export const transcriptLog = sqliteTable(
  "transcript_log",
  {
    event: text("event_json", { mode: "json" }).$type<StreamEvent>(),
    position: integer(),
    revision: integer().notNull(),
    sessionId: text("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.sessionId, table.revision] }),
    index("transcript_checkpoints")
      .on(table.sessionId, table.revision)
      .where(sql`${table.event} IS NULL`),
    index("transcript_history")
      .on(table.sessionId, table.revision, table.position)
      .where(sql`${table.position} IS NOT NULL`),
    check(
      "transcript_entry",
      sql`${table.revision} > 0 AND
      (${table.position} IS NULL OR (${table.position} >= 0 AND ${table.event} IS NULL)) AND
      (${table.event} IS NULL OR json_extract(${table.event}, '$.id') IS ${table.revision})`,
    ),
  ],
);
export const activeStreams = sqliteTable(
  "active_streams",
  {
    callId: text("call_id"),
    id: integer().notNull(),
    inputId: integer("input_id").notNull(),
    kind: text({ enum: streamEventKinds }).notNull(),
    messageId: text("message_id").notNull(),
    partId: text("part_id").notNull(),
    sessionId: text("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.sessionId, table.id] }),
    foreignKey({
      columns: [table.sessionId, table.id],
      foreignColumns: [transcriptLog.sessionId, transcriptLog.revision],
    }).onDelete("cascade"),
    index("active_streams_tool_identity")
      .on(table.sessionId, table.callId)
      .where(sql`${table.callId} IS NOT NULL`),
    index("active_streams_input").on(table.inputId, table.id),
    foreignKey({
      columns: [table.sessionId, table.inputId],
      foreignColumns: [inputs.sessionId, inputs.id],
    }).onDelete("cascade"),
    check(
      "active_streams_kind",
      sql`${table.kind} in ('assistant_reasoning_delta', 'assistant_text_delta', 'tool_call_delta', 'tool_finished', 'tool_started', 'user_appended')`,
    ),
    check(
      "active_streams_tool_call",
      sql`${table.kind} NOT IN ('tool_started','tool_finished') OR ${table.callId} IS NOT NULL`,
    ),
  ],
);
