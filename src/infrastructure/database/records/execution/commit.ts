import type { Database } from "bun:sqlite";

import { and, eq, isNotNull, or, sql } from "drizzle-orm";

import {
  decideExecution,
  type ExecutionEvent,
} from "../../../../domain/execution/lifecycle/decisions";
import { sessionNotFound } from "../../../../failures/rejections";
import { localize } from "../../../../i18n/server";
import { runs, sessions } from "../../schema";
import { activeRuns } from "../../schema/execution";
import { runTransaction, sessionDatabase } from "../../sqlite/connection";
import { touchSessionRecord } from "../session/metadata";
import { appendCheckpoint } from "../transcript/journal";
import { releaseRun } from "./runs/mutations";
import { readProgress } from "./runs/progress";

const states = new WeakMap<Database, ReturnType<typeof prepareStates>>();
function prepareStates(db: Database) {
  const select = () =>
    sessionDatabase(db)
      .select({
        sessionId: sessions.id,
        control: sessions.control,
        runId: runs.id,
        runStatus: runs.status,
      })
      .from(sessions)
      .leftJoin(runs, and(eq(runs.sessionId, sessions.id), activeRuns()));
  return {
    one: select()
      .where(eq(sessions.id, sql.placeholder("sessionId")))
      .prepare(),
    interrupted: select()
      .where(or(isNotNull(runs.id), eq(sessions.control, "step")))
      .prepare(),
  };
}

export function recoverInterruptedRuns(db: Database) {
  runTransaction(
    db,
    () => {
      for (const state of states.getOrInsertComputed(db, prepareStates).interrupted.all()) {
        persist(db, state.sessionId, decideExecution(state, { kind: "recover" }));
      }
    },
    "immediate",
  );
}

export function applyExecution(db: Database, sessionId: string, event: ExecutionEvent) {
  const state = states.getOrInsertComputed(db, prepareStates).one.get({ sessionId });
  if (!state) {
    throw sessionNotFound(sessionId);
  }
  const progress =
    event.kind === "finish" && state.runId !== null ? readProgress(db, state.runId) : undefined;
  return persist(db, sessionId, decideExecution({ ...state, progress }, event));
}

function persist(
  db: Database,
  sessionId: string,
  { control, run }: ReturnType<typeof decideExecution>,
) {
  const orm = sessionDatabase(db);
  if (run) {
    const { id, status, error } = run,
      updated = orm
        .update(runs)
        .set({ status, error })
        .where(and(eq(runs.id, id), eq(runs.sessionId, sessionId), activeRuns()))
        .run();
    if (updated.changes !== 1) {
      throw new Error(localize("database:execution.runMissingForUpdate", { runId: id.toString() }));
    }
    if (status === "done") {
      releaseRun(db, sessionId, id);
    }
  }
  if (control) {
    const updated = orm
      .update(sessions)
      .set({ control, updatedAt: sql`max(${sessions.updatedAt}, unixepoch())` })
      .where(eq(sessions.id, sessionId))
      .run();
    if (updated.changes !== 1) {
      throw sessionNotFound(sessionId);
    }
    appendCheckpoint(db, sessionId);
  } else if (run) {
    touchSessionRecord(db, sessionId);
  }
  return Boolean(control || run);
}
