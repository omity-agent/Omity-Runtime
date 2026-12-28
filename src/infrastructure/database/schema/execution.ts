import { sql } from "drizzle-orm";
import {
  check,
  customType,
  foreignKey,
  integer,
  type SQLiteColumn,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import type { RunCursor } from "../../../domain/execution/cursor";
import type { RunStatus } from "../../../domain/session/control";
import type { ErrorDetails } from "../../../failures/details";
import { parseError, stringifyError } from "../../../failures/persistence";
import { sessions } from "./session";
const errorDetails = customType<{ data: ErrorDetails; driverData: string }>({
  dataType: () => "text",
  fromDriver: parseError,
  toDriver: stringifyError,
});
export const runs = sqliteTable(
  "runs",
  {
    error: errorDetails("error_json"),
    id: integer().primaryKey({ autoIncrement: true }),
    sessionId: text("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    status: text().$type<RunStatus>().notNull(),
  },
  (table) => [
    check(
      "runs_status",
      sql`${table.status} in ('pending', 'running', 'paused', 'done', 'canceled')`,
    ),
    uniqueIndex("runs_owner").on(table.sessionId, table.id),
    uniqueIndex("runs_active_session").on(table.sessionId).where(activeRuns(table.status)),
  ],
);
export function activeRuns(status: SQLiteColumn = runs.status) {
  return sql`${status} in ('pending', 'running', 'paused')`;
}
export const runProgress = sqliteTable("run_progress", {
  action: text("action_json", { mode: "json" }).$type<RunCursor>().notNull(),
  runId: integer("run_id")
    .primaryKey()
    .references(() => runs.id, { onDelete: "cascade" }),
  transcriptRevision: integer("transcript_revision").notNull(),
  version: integer().notNull(),
});
export const inputs = sqliteTable(
  "inputs",
  {
    content: text().notNull(),
    delivery: text({ enum: ["pending", "consumed", "canceled"] })
      .notNull()
      .default("pending"),
    id: integer().primaryKey({ autoIncrement: true }),
    ordinal: integer().notNull(),
    runId: integer("run_id").notNull(),
    sessionId: text("session_id").notNull(),
    submissionId: text("submission_id"),
  },
  (table) => [
    check("inputs_delivery", sql`${table.delivery} in ('pending', 'consumed', 'canceled')`),
    check("inputs_ordinal", sql`${table.ordinal} >= 0`),
    foreignKey({
      columns: [table.sessionId, table.runId],
      foreignColumns: [runs.sessionId, runs.id],
    }).onDelete("cascade"),
    uniqueIndex("inputs_owner").on(table.sessionId, table.id),
    uniqueIndex("inputs_order").on(table.runId, table.ordinal),
    uniqueIndex("inputs_submission").on(table.sessionId, table.submissionId),
  ],
);
export const toolCancellations = sqliteTable(
  "tool_cancellations",
  {
    callId: text("call_id").notNull(),
    requestedAt: integer("requested_at").notNull(),
    sessionId: text("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
  },
  (table) => [uniqueIndex("tool_cancellations_identity").on(table.sessionId, table.callId)],
);
