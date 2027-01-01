import type { Database } from "bun:sqlite";

import mitt from "mitt";

import { compareRecency } from "../domain/session/recency";
import { claimShortId } from "../domain/session/shortId";
import { sessionNotFound } from "../failures/rejections";
import { sessionOverviewRows } from "../infrastructure/database/projections/sessionOverview";
import { observeTranscript } from "../infrastructure/database/records/transcript/journal";
import { deriveSessionTitle } from "../infrastructure/database/records/transcript/messages/deriveTitle";
import { runTransaction } from "../infrastructure/database/sqlite/connection";
type SessionOverview = ReturnType<typeof sessionOverviewRows>[number];
export type RegisteredSession = SessionOverview & {
  title: string;
};
export class AppRegistry {
  private readonly sessions = new Map<string, RegisteredSession>();
  readonly events = mitt<{ changed: string; removed: string; userMessages: void }>();
  constructor(readonly db: Database) {
    runTransaction(db, () => {
      for (const row of sessionOverviewRows(db)) {
        this.sessions.set(row.id, toSession(db, row));
      }
    });
    observeTranscript(db, {
      checkpoint: (id, _revision, position) => this.committed(id, position),
      removed: (id) => this.remove(id),
      userMessages: (id) => this.notifyUserMessages(this.sessions.get(id)),
    });
  }
  add(id: string, userMessagesChanged = false) {
    const session = this.refresh(id);
    if (!session) {
      throw sessionNotFound(id);
    }
    if (userMessagesChanged) {
      this.notifyUserMessages(session);
    }
    this.events.emit("changed", id);
  }
  private committed(id: string, position?: number) {
    const previous = this.sessions.get(id);
    if (!previous) {
      return;
    }
    const current = this.refresh(id, position === undefined ? previous.title : undefined);
    if (!current) {
      this.remove(id);
      return;
    }
    this.events.emit("changed", id);
    if (current.parentId && current.control !== previous.control) {
      this.events.emit("changed", current.parentId);
    }
  }
  list() {
    return [...this.sessions.values()].toSorted(compareRecency);
  }
  children(parentId: string) {
    return [...this.sessions.values()].filter((session) => session.parentId === parentId);
  }
  allocateChildId(parentId: string) {
    const occupied = new Set(this.children(parentId).map((child) => child.logicalId));
    return claimShortId((id) => !occupied.has(id));
  }
  childForCall(parentId: string, callId: string) {
    return this.children(parentId).find((child) => child.callId === callId);
  }
  requireChild(parentId: string, logicalId: string) {
    const child = this.children(parentId).find((session) => session.logicalId === logicalId);
    if (!child) {
      throw sessionNotFound(logicalId);
    }
    return child;
  }
  require(id: string) {
    const session = this.sessions.get(id);
    if (!session) {
      throw sessionNotFound(id);
    }
    return session;
  }
  private refresh(id: string, title?: string) {
    const { db } = this,
      session = runTransaction(db, () => {
        const [row] = sessionOverviewRows(db, id);
        return row && toSession(db, row, title);
      });
    if (session) {
      this.sessions.set(id, session);
    }
    return session;
  }
  read<T>(id: string, operation: (db: Database) => T): T {
    this.require(id);
    return operation(this.db);
  }
  private remove(id: string) {
    const session = this.sessions.get(id);
    if (session) {
      this.sessions.delete(id);
      this.events.emit("removed", id);
      this.notifyUserMessages(session);
    }
  }
  private notifyUserMessages(session?: RegisteredSession) {
    if (session?.parentId === null) {
      this.events.emit("userMessages");
    }
  }
}

function toSession(
  db: Database,
  row: SessionOverview,
  title = deriveSessionTitle(db, row.id),
): RegisteredSession {
  return { ...row, title };
}
