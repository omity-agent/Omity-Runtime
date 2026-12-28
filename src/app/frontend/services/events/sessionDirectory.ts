import type { QueryClient } from "@tanstack/react-query";
import { isEqual } from "es-toolkit";
import mitt from "mitt";
import { useEffect, useSyncExternalStore } from "react";

import { isRunningStatus } from "../../../../domain/session/control";
import { bootstrap, type SessionInfo } from "../client";
import { transcriptKey } from "../transcript/query";
import type { readDeletedEvent, readSessionEvent, readSessionsEvent } from "./data";
import { SessionVersions } from "./ordering";
export const predictionKey = (sessionId: string) => ["predictions", sessionId] as const;
type Change = ReturnType<typeof readSessionEvent | typeof readDeletedEvent>;
const directories = new WeakMap<QueryClient, SessionDirectory>();
class SessionDirectory {
  private readonly versions = new SessionVersions();
  private readonly entries = new Map<string, SessionInfo>();
  private readonly changes = mitt<{ change: undefined }>();
  private activeId?: string;
  private sessions: SessionInfo[] = [];
  private unread: ReadonlySet<string> = new Set();
  constructor(private readonly removed: (id: string) => void) {}
  async load(signal: AbortSignal) {
    const requestedIn = this.versions.epoch,
      { sessions, stateId, ...settings } = await bootstrap(signal);
    signal.throwIfAborted();
    this.replace({ sessions, stateId }, requestedIn);
    return settings;
  }
  synchronize(snapshot: ReturnType<typeof readSessionsEvent>) {
    this.replace(snapshot, this.versions.epoch);
  }
  private replace(
    { sessions, stateId }: ReturnType<typeof readSessionsEvent>,
    requestedIn: string | undefined,
  ) {
    if (!this.versions.acceptSnapshot(stateId, requestedIn)) {
      return;
    }
    const incoming = new Map(sessions.map((session) => [session.id, session]));
    for (const id of this.entries.keys()) {
      if (!incoming.has(id) && !this.versions.newerThanSnapshot(id)) {
        this.write(id, undefined);
      }
    }
    for (const [id, session] of incoming) {
      if (!this.versions.newerThanSnapshot(id)) {
        this.write(id, session);
      }
    }
    this.publish();
  }
  apply(change: Change) {
    const id = "deleted" in change ? change.deleted : change.session.id;
    if (!this.versions.acceptChange(id, change.stateId)) {
      return false;
    }
    this.write(id, "session" in change ? change.session : undefined);
    this.publish();
    return true;
  }
  view(sessionId?: string) {
    this.activeId = sessionId;
    if (sessionId && this.unread.has(sessionId)) {
      const unread = new Set(this.unread);
      unread.delete(sessionId);
      this.unread = unread;
      this.changes.emit("change");
    }
  }
  subscribe = (listener: () => void) => {
    this.changes.on("change", listener);
    return () => {
      this.changes.off("change", listener);
    };
  };
  list = () => this.sessions;
  unreadIds = () => this.unread;
  private write(id: string, session: SessionInfo | undefined) {
    const previous = this.entries.get(id);
    if (isEqual(previous, session)) {
      return;
    }
    if (session) {
      this.entries.set(id, session);
    } else {
      this.entries.delete(id);
      this.removed(id);
    }
    const unread = new Set(this.unread);
    if (!session || id === this.activeId || isRunningStatus(session.status)) {
      unread.delete(id);
    } else if (isRunningStatus(previous?.status)) {
      unread.add(id);
    }
    if (unread.size !== this.unread.size) {
      this.unread = unread;
    }
  }
  private publish() {
    this.sessions = [...this.entries.values()].toSorted(
      (left, right) => right.updatedAt - left.updatedAt || right.createdAt - left.createdAt,
    );
    this.changes.emit("change");
  }
}
export function sessionDirectory(client: QueryClient) {
  return directories.getOrInsertComputed(
    client,
    () =>
      new SessionDirectory((id) => {
        client.removeQueries({ queryKey: transcriptKey(id) });
        client.removeQueries({ queryKey: predictionKey(id) });
      }),
  );
}
export function clearSessionDirectory(client: QueryClient) {
  directories.delete(client);
}
export function useSessionAttention(client: QueryClient, activeId?: string) {
  const directory = sessionDirectory(client),
    unread = useSyncExternalStore(directory.subscribe, directory.unreadIds);
  useEffect(() => {
    directory.view(activeId);
  }, [activeId, directory]);
  return unread;
}
