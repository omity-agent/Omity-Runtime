import type { Database } from "bun:sqlite";

import { eq, sql } from "drizzle-orm";

import { hookUsage } from "../../schema";
import { sessionDatabase } from "../../sqlite/connection";
export function consumeHookUsage(
  db: Database,
  sessionId: string,
  hookId: string,
  limit: number,
): boolean {
  if (limit === -1) {
    return true;
  }
  if (limit === 0) {
    return false;
  }
  return Boolean(
    sessionDatabase(db)
      .insert(hookUsage)
      .values({ hookId, sessionId, usedCount: 1 })
      .onConflictDoUpdate({
        set: { usedCount: sql`${hookUsage.usedCount} + 1` },
        setWhere: sql`${hookUsage.usedCount} < ${limit}`,
        target: [hookUsage.sessionId, hookUsage.hookId],
      })
      .returning({ hookId: hookUsage.hookId })
      .get(),
  );
}
export function readHookUsage(db: Database, sessionId: string) {
  return sessionDatabase(db)
    .select({ hookId: hookUsage.hookId, usedCount: hookUsage.usedCount })
    .from(hookUsage)
    .where(eq(hookUsage.sessionId, sessionId))
    .all();
}
