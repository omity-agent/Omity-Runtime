import { foreignKey, index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

import type { ToolMessage } from "../../../domain/conversation/messages";
import type { RunCursor } from "../../../domain/execution/cursor";
import type { Outcome, StepRequest } from "../../../domain/execution/workflow/steps";
import { messages } from "./conversation";
import { runs } from "./execution";
import { sessions } from "./session";
export const outcomes = sqliteTable(
  "step_outcomes",
  {
    sessionId: text("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    id: text().notNull(),
    value: text("value_json", { mode: "json" }).$type<Outcome>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.id] })],
);
export const executionSteps = sqliteTable(
  "execution_steps",
  {
    runId: integer("run_id").notNull(),
    version: integer().notNull(),
    slot: text().notNull(),
    attempt: text().notNull(),
    request: text("request_json", { mode: "json" }).$type<StepRequest>().notNull(),
    sessionId: text("session_id").notNull(),
    outcomeId: text("outcome_id"),
    finishedEvent: integer("finished_event"),
  },
  (t) => [
    primaryKey({ columns: [t.runId, t.version, t.slot] }),
    foreignKey({
      columns: [t.sessionId, t.runId],
      foreignColumns: [runs.sessionId, runs.id],
    }).onDelete("cascade"),
    foreignKey({
      columns: [t.sessionId, t.outcomeId],
      foreignColumns: [outcomes.sessionId, outcomes.id],
    }).onDelete("cascade"),
    index("steps_finished").on(t.runId, t.finishedEvent),
  ],
);
export const forkAnchors = sqliteTable("fork_anchors", {
  messageId: integer("message_id")
    .primaryKey()
    .references(() => messages.id, { onDelete: "cascade" }),
  before: text("before_json", { mode: "json" }).$type<RunCursor>(),
  after: text("after_json", { mode: "json" }).$type<RunCursor>(),
  end: integer(),
  hostedComplete: integer("hosted_complete", { mode: "boolean" }).notNull(),
  usage: text("usage_json", { mode: "json" })
    .$type<{ hookId: string; usedCount: number }[]>()
    .notNull(),
});
export const childTurns = sqliteTable("child_turns", {
  messageId: integer("message_id")
    .primaryKey()
    .references(() => messages.id, { onDelete: "cascade" }),
  callId: text("call_id").notNull(),
  point: text("point_json", { mode: "json" })
    .$type<NonNullable<ToolMessage["subagent"]>>()
    .notNull(),
});
export const runReplies = sqliteTable(
  "run_replies",
  {
    runId: integer("run_id")
      .notNull()
      .references(() => runs.id, { onDelete: "cascade" }),
    reply: text().notNull(),
    end: integer().notNull(),
  },
  (t) => [primaryKey({ columns: [t.runId, t.end] })],
);
