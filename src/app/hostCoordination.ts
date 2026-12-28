import type { ModelRetryWarning } from "../domain/execution/retryWarning";
import type { AppSettings } from "../domain/settings/definition";
import type { SettingsContext } from "../infrastructure/configuration/settings/context";
import type { AgentDatabase } from "../infrastructure/database/agentDatabase";
import type { BuiltInToolOptions } from "../infrastructure/toolbox/loadBuiltIns";
import type { AskUserRuntime } from "../infrastructure/toolbox/runtime";
import type { AppEvents } from "./events";
import { type AppHostEvents, AppHosts } from "./hosts";
import type { ObservedSessions } from "./observedSessions";
import type { RegisteredSession } from "./registry";
import { createAppMcp } from "./runtime/resources/toolPool";
import { projectSession } from "./sessionState";
function controllerHostEvents(
  events: AppEvents,
  views: ObservedSessions,
  prediction: (sessionId: string) => void,
  onFailure: (id: string) => void,
): AppHostEvents {
  return {
    activity: (sessionId, activity) => {
      if (activity === "idle") {
        prediction(sessionId);
      }
      views.publishActivity(sessionId);
    },
    changed: (id, finalText) => views.refresh(id, finalText),
    failure: (sessionId, error) => {
      onFailure(sessionId);
      events.notifyFailure({ error, sessionId });
    },
    warning: (sessionId, warning: ModelRetryWarning) => {
      events.notifyWarning({ ...warning, details: { ...warning.details, sessionId } });
    },
  };
}
export function createControllerHosts(options: {
  askUser: AskUserRuntime;
  subagent: NonNullable<BuiltInToolOptions["subagent"]>;
  context: SettingsContext;
  database: AgentDatabase;
  events: AppEvents;
  prediction: (sessionId: string) => void;
  onFailure: (id: string) => void;
  root: string;
  views: ObservedSessions;
  settings: AppSettings;
}) {
  const { askUser, context, database, events, prediction, root, views, settings } = options;
  return new AppHosts(
    controllerHostEvents(events, views, prediction, options.onFailure),
    database,
    settings.host.shutdownTimeoutMs,
    createAppMcp(root, settings.logging.level, context, askUser, options.subagent),
    context,
  );
}
export function controllerSessionInfo(
  session: RegisteredSession,
  hosts: AppHosts,
  askUser: AskUserRuntime,
) {
  return projectSession(
    session,
    hosts.activity(session.id),
    hosts.error(session.id),
    askUser.question(session.id),
  );
}
