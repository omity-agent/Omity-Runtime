import { maxBy, memoize } from "es-toolkit";

import { isRunningStatus } from "../../../../domain/session/control";
import { compareRecency } from "../../../../domain/session/recency";
import { uiBehavior } from "../../presentation/preferences";
import type { SessionInfo } from "../../services/client";
const dayMs = 86_400_000,
  hourMs = 3_600_000,
  minuteMs = 60_000,
  weekMs = 604_800_000;
export interface WorkspaceGroup {
  workspace: string;
  sessions: SessionInfo[];
  runningCount: number;
  createdAt: number;
  updatedAt: number;
}
function isRunning(session: SessionInfo) {
  return isRunningStatus(session.status);
}
export function groupSessions(sessions: SessionInfo[]): WorkspaceGroup[] {
  return [...Map.groupBy(sessions, (session) => session.workspace)]
    .map(toGroup)
    .toSorted(compareGroups);
}
export function recentSessions(sessions: SessionInfo[], unreadIds: ReadonlySet<string>) {
  const needsAttention = (session: SessionInfo) => isRunning(session) || unreadIds.has(session.id);
  return sessions
    .toSorted(
      (left, right) =>
        Number(needsAttention(right)) - Number(needsAttention(left)) ||
        compareSessions(left, right),
    )
    .slice(0, uiBehavior.recentSessions);
}
export function workspaceLabel(workspace: string) {
  const parts = workspace.split(/[\\/]+/u).filter(Boolean);
  return parts.at(-1) ?? workspace;
}
const relativeTime = memoize(
    (locale: string) => new Intl.RelativeTimeFormat(locale, { numeric: "auto" }),
  ),
  calendarDate = memoize(
    (locale: string) => new Intl.DateTimeFormat(locale, { day: "numeric", month: "numeric" }),
  ),
  intervals = [
    { step: minuteMs, unit: "second", until: minuteMs },
    { step: minuteMs, unit: "minute", until: hourMs },
    { step: hourMs, unit: "hour", until: dayMs },
    { step: dayMs, unit: "day", until: weekMs },
  ] as const;
export function sessionTime(updatedAt: number, locale: string, now: number) {
  const timestamp = updatedAt * 1000,
    elapsed = Math.max(0, now - timestamp),
    interval = intervals.find(({ until }) => elapsed < until);
  if (!interval) {
    return { label: calendarDate(locale).format(timestamp) };
  }
  const { step, unit } = interval,
    count = Math.floor(elapsed / step);
  return {
    label: relativeTime(locale).format(-count, unit),
    refreshAt: now + step - (elapsed % step),
  };
}
function toGroup([workspace, source]: [string, SessionInfo[]]): WorkspaceGroup {
  const sessions = source.toSorted(compareSessions);
  return {
    createdAt: maxBy(sessions, (session) => session.createdAt)!.createdAt,
    runningCount: sessions.filter(isRunning).length,
    sessions,
    updatedAt: maxBy(sessions, (session) => session.updatedAt)!.updatedAt,
    workspace,
  };
}
function compareSessions(left: SessionInfo, right: SessionInfo) {
  const runningOrder = Number(isRunning(right)) - Number(isRunning(left));
  if (runningOrder !== 0) {
    return runningOrder;
  }
  if (isRunning(left)) {
    return right.createdAt - left.createdAt || left.id.localeCompare(right.id);
  }
  return compareRecency(left, right) || left.id.localeCompare(right.id);
}
function compareGroups(left: WorkspaceGroup, right: WorkspaceGroup) {
  const runningOrder = Number(right.runningCount > 0) - Number(left.runningCount > 0);
  if (runningOrder !== 0) {
    return runningOrder;
  }
  const recencyOrder =
    left.runningCount > 0 ? right.createdAt - left.createdAt : right.updatedAt - left.updatedAt;
  return recencyOrder || left.workspace.localeCompare(right.workspace);
}
