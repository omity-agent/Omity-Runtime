import { inArray } from "drizzle-orm";
import { check, index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

import { type Control, controlSchema } from "../../../domain/session/control";
import type { SessionDefinition } from "../../../domain/session/snapshot";
export const sessions = sqliteTable(
  "sessions",
  {
    control: text().$type<Control>().notNull(),
    createdAt: integer("created_at").notNull(),
    definition: text("definition_json", { mode: "json" }).$type<SessionDefinition>().notNull(),
    id: text().primaryKey(),
    profiles: text("profiles_json", { mode: "json" }).$type<string[]>().notNull(),
    transcriptRevision: integer("transcript_revision").notNull().default(0),
    updatedAt: integer("updated_at").notNull(),
    workspace: text().notNull(),
  },
  (table) => [
    check("sessions_control", inArray(table.control, controlSchema.options).inlineParams()),
  ],
);
export const composerDrafts = sqliteTable("composer_drafts", {
  content: text().notNull(),
  revision: integer().notNull(),
  sessionId: text("session_id")
    .primaryKey()
    .references(() => sessions.id, { onDelete: "cascade" }),
});
export const preparationDrafts = sqliteTable("preparation_drafts", {
  content: text().notNull(),
  id: integer().primaryKey(),
  revision: integer().notNull(),
});
export const inputPredictions = sqliteTable("input_predictions", {
  candidates: text("candidates_json", { mode: "json" }).$type<string[]>().notNull(),
  sessionId: text("session_id")
    .primaryKey()
    .references(() => sessions.id, { onDelete: "cascade" }),
  transcriptRevision: integer("transcript_revision").notNull(),
});
export const hookUsage = sqliteTable(
  "hook_usage",
  {
    hookId: text("hook_id").notNull(),
    sessionId: text("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    usedCount: integer("used_count").notNull(),
  },
  (table) => [uniqueIndex("hook_usage_identity").on(table.sessionId, table.hookId)],
);
export const temporaryFolders = sqliteTable("temporary_folders", {
  path: text().primaryKey(),
});
export const folderReferences = sqliteTable(
  "folder_references",
  {
    path: text()
      .notNull()
      .references(() => temporaryFolders.path),
    sessionId: text("session_id")
      .primaryKey()
      .references(() => sessions.id, { onDelete: "cascade" }),
  },
  (table) => [index("folder_references_path").on(table.path)],
);
