import type { createAgent } from "../agent";
import type { ErrorDetails } from "../failures/details";
import type { AgentDatabase } from "../infrastructure/database/agentDatabase";
import type { Logger } from "../infrastructure/logging/logger";
import type { BrowserWarning, HostActivity, Settings } from "../types";
import type { HostNotifications } from "./execution/notifications";
export interface HostObserver {
  activity?: (sessionId: string, status: HostActivity) => void;
  changed?: (sessionId: string) => void;
  failure?: (sessionId: string, error: ErrorDetails) => void;
  token?: (sessionId: string, inputId: number, text: string) => void;
  warning?: (sessionId: string, warning: BrowserWarning) => void;
}
export interface HostContext {
  controller: AbortController;
  db: AgentDatabase;
  agent: ReturnType<typeof createAgent>;
  logger: Logger;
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
