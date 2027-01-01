import type { Database } from "bun:sqlite";

import { desc, eq } from "drizzle-orm";

import { localize } from "../../../i18n/server";
import { readHookUsage } from "../records/execution/hookUsage";
import { runReplies, runs } from "../schema";
import { sessionDatabase } from "../sqlite/connection";

export function completedTurn(db: Database, sessionId: string) {
  const row = sessionDatabase(db)
    .select({ status: runs.status, reply: runReplies.reply, end: runReplies.end })
    .from(runs)
    .leftJoin(runReplies, eq(runReplies.runId, runs.id))
    .where(eq(runs.sessionId, sessionId))
    .orderBy(desc(runs.id), desc(runReplies.end))
    .get();
  if (row?.status !== "done" || !row.reply || row.end === null) {
    throw new Error(localize("runtime:run.finalTextMissing"));
  }
  return { reply: row.reply, end: row.end, usage: readHookUsage(db, sessionId) };
}
