import type { Emitter } from "mitt";

import type { ToolExecutions } from "../../agent/cancellations";
import type { ModelRetryWarning } from "../../domain/execution/retryWarning";
import type { HostActivity } from "../../domain/session/control";
import type { ErrorDetails } from "../../failures/details";
import type { HostObserver } from "../../runtime/context";
import type { HostNotifications } from "../../runtime/execution/notifications";
export interface RunningHost {
  activity: HostActivity;
  done: Promise<void>;
  executions: ToolExecutions;
  force: AbortController;
  notifications: HostNotifications;
  ready: Promise<void>;
  stopping: AbortController;
}
export type HostEvents = Record<"changed" | "idle", string> & {
  completed: { sessionId: string; runId: number; text: string };
  canceled: { sessionId: string; runId: number };
  failure: { sessionId: string; error: ErrorDetails; runId?: number };
  warning: ModelRetryWarning;
};
export function createHostObserver(
  events: Emitter<HostEvents>,
  running: ReadonlyMap<string, RunningHost>,
  force: AbortController,
): HostObserver {
  return {
    activity: (sessionId, activity) => {
      const host = running.get(sessionId);
      if (host?.force !== force || host.activity === activity) {
        return;
      }
      host.activity = activity;
      events.emit("changed", sessionId);
      if (activity === "idle") {
        events.emit("idle", sessionId);
      }
    },
    canceled: (sessionId, runId) => events.emit("canceled", { runId, sessionId }),
    completed: (sessionId, runId, text) => events.emit("completed", { runId, sessionId, text }),
    failure: (sessionId, error, runId) => events.emit("failure", { error, runId, sessionId }),
    warning: (sessionId, warning) => {
      events.emit("warning", { ...warning, details: { ...warning.details, sessionId } });
    },
  };
}
