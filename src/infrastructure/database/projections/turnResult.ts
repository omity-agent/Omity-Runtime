import type { Database } from "bun:sqlite";

import { and, desc, eq, isNotNull, max, sql } from "drizzle-orm";

import { messageContentToText } from "../../../domain/conversation/content";
import { localize } from "../../../i18n/server";
import { readHookUsage } from "../records/execution/hookUsage";
import { decodeMessage } from "../records/transcript/messages/serialization";
import { messages, runs } from "../schema";
import { sessionDatabase } from "../sqlite/connection";

export function readCompletedReply(db: Database, sessionId: string) {
  const orm = sessionDatabase(db),
    latest = orm
      .select({ status: runs.status })
      .from(runs)
      .where(eq(runs.sessionId, sessionId))
      .orderBy(desc(runs.id))
      .limit(1)
      .get();
  if (latest?.status === "canceled") {
    throw new Error(localize("runtime:run.cancelled"));
  }
  const row = orm
      .select({ messageJson: sql<string>`${messages.message}`, sourceId: messages.sourceId })
      .from(messages)
      .where(
        and(
          eq(messages.sessionId, sessionId),
          isNotNull(messages.position),
          sql`json_extract(${messages.message}, '$.role') in ('assistant', 'user')`,
        ),
      )
      .orderBy(desc(messages.position))
      .limit(1)
      .get(),
    message = row && decodeMessage(row.messageJson, row.sourceId),
    text = message?.role === "assistant" && messageContentToText(message);
  if (latest?.status !== "done" || !text) {
    throw new Error(localize("runtime:run.finalTextMissing"));
  }
  return text;
}
export function readTurnBoundary(db: Database, sessionId: string) {
  const { position } = sessionDatabase(db)
    .select({ position: max(messages.position) })
    .from(messages)
    .where(eq(messages.sessionId, sessionId))
    .get()!;
  if (position === null) {
    throw new Error(localize("runtime:run.finalTextMissing"));
  }
  return { end: position + 1, usage: readHookUsage(db, sessionId) };
}
