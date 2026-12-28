import type { Agent } from "../agent/contract";
import type { ModelRetryWarning } from "../domain/execution/retryWarning";
import type { RunStore } from "../domain/execution/runStore";
import type { RunLogger } from "../domain/logging";
import type { HostActivity } from "../domain/session/control";
import type { Settings } from "../domain/settings/definition";
import type { ErrorDetails } from "../failures/details";
import type { HostNotifications } from "./execution/notifications";
export interface HostObserver {
  activity?: (sessionId: string, status: HostActivity) => void;
  completed?: (sessionId: string, runId: number, text: string) => void;
  canceled?: (sessionId: string, runId: number) => void;
  failure?: (sessionId: string, error: ErrorDetails, runId: number) => void;
  token?: (sessionId: string, inputId: number, text: string) => void;
  warning?: (sessionId: string, warning: ModelRetryWarning) => void;
}
export interface HostContext {
  controller: AbortController;
  db: RunStore;
  agent: Agent;
  logger: RunLogger;
  notifications: HostNotifications;
  observer?: HostObserver;
  sessionId: string;
  settings: Settings;
  stopping?: AbortSignal;
}
export function waitForWake(
  ctx: Pick<HostContext, "controller" | "notifications" | "stopping">,
  checkpoint = ctx.notifications.checkpoint(),
  deadline?: AbortSignal,
) {
  const signals = [ctx.controller.signal];
  if (ctx.stopping) {
    signals.push(ctx.stopping);
  }
  if (deadline) {
    signals.push(deadline);
  }
  return ctx.notifications.wait(checkpoint, AbortSignal.any(signals));
}
