import type { Database } from "bun:sqlite";

import { and, eq, isNotNull, max, sql } from "drizzle-orm";

import { settingsProfileNamesSchema } from "../../configuration/settings/context";
import { folderReferences, messages, sessions } from "../schema";
import { activeRuns, runs } from "../schema/execution";
import { sessionDatabase } from "../sqlite/connection";
const statements = new WeakMap<Database, ReturnType<typeof prepareOverviews>>();
export function sessionOverviewRows(db: Database, sessionId?: string) {
  const queries = statements.getOrInsertComputed(db, prepareOverviews),
    rows = sessionId === undefined ? queries.all.all() : queries.one.all({ sessionId });
  return rows.map(({ error, profiles, ...session }) =>
    Object.assign(session, {
      error: session.runStatus === "paused" ? error : null,
      profiles: settingsProfileNamesSchema.parse(profiles),
    }),
  );
}
function prepareOverviews(db: Database) {
  const orm = sessionDatabase(db),
    latestMessage = orm
      .select({ createdAt: max(messages.createdAt) })
      .from(messages)
      .where(and(eq(messages.sessionId, sessions.id), isNotNull(messages.position))),
    fields = {
      callId: sql<string | null>`json_extract(${sessions.definition}, '$.delegation.callId')`,
      control: sessions.control,
      createdAt: sessions.createdAt,
      error: runs.error,
      id: sessions.id,
      logicalId: sql<string | null>`json_extract(${sessions.definition}, '$.delegation.logicalId')`,
      parentId: sql<string | null>`json_extract(${sessions.definition}, '$.delegation.parentId')`,
      profiles: sessions.profiles,
      runStatus: runs.status,
      tempKey: folderReferences.path,
      updatedAt:
        sql`max(${sessions.updatedAt}, coalesce((${latestMessage}), ${sessions.updatedAt}))`.mapWith(
          Number,
        ),
      workspace: sessions.workspace,
    },
    select = () =>
      orm
        .select(fields)
        .from(sessions)
        .innerJoin(folderReferences, eq(folderReferences.sessionId, sessions.id))
        .leftJoin(runs, and(eq(runs.sessionId, sessions.id), activeRuns()));
  return {
    all: select().prepare(),
    one: select()
      .where(eq(sessions.id, sql.placeholder("sessionId")))
      .prepare(),
  };
}
