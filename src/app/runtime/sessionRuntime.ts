import { AskUserRuntime } from "../../infrastructure/toolbox/runtime";
import type { AppEvents } from "../events";
import { AppHosts } from "../hosts";
import { ObservedSessions } from "../observedSessions";
import { createSessionPredictions } from "../prediction/settingsSource";
import { SessionState } from "../sessionState";
import type { prepareController } from "./prepareController";
import { createAppMcp } from "./resources/toolPool";
import { runSubagent } from "./sessions/delegation";
import { SessionLifecycle } from "./sessions/lifecycle";
import { PendingTurns } from "./sessions/pendingTurns";
export function createSessionRuntime(
  root: string,
  { database, registry, settings, settingsContext }: ReturnType<typeof prepareController>,
  events: AppEvents,
) {
  const changed = (id: string) => registry.events.emit("changed", id),
    askUser = new AskUserRuntime(changed),
    calls = new PendingTurns(changed),
    prediction = createSessionPredictions(registry, settingsContext),
    hosts = new AppHosts(database, settings.host.shutdownTimeoutMs, settingsContext, (children) =>
      createAppMcp(root, settings.logging.level, settingsContext, askUser, (input, context) =>
        runSubagent({ calls, database, hosts: children, registry }, input, context),
      ),
    ),
    state = new SessionState(registry, hosts, calls),
    lifecycle = new SessionLifecycle(database, registry, hosts, calls, state),
    views = new ObservedSessions(database, registry, events, (session) =>
      state.project(session, askUser.question(session.id)),
    );
  hosts.events.on("changed", changed);
  hosts.events.on("idle", (id) => {
    if (!registry.require(id).parentId) {
      void prediction.onIdle(id);
    }
  });
  hosts.events.on("failure", ({ error, sessionId }) => events.notifyFailure({ error, sessionId }));
  hosts.events.on("warning", (warning) => events.notifyWarning(warning));
  return { askUser, hosts, lifecycle, prediction, views };
}
