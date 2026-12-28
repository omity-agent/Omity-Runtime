import { reportBrowserWarning, reportSessionFailure, restoreSessionConsole } from "./console";
import {
  readDeletedEvent,
  readFailureEvent,
  readSessionEvent,
  readSessionsEvent,
  readWarningEvent,
} from "./data";
import { subscribeEvents } from "./subscription";
export function subscribeStateEvents(
  source: Parameters<typeof subscribeEvents>[0],
  handlers: {
    deleted: (change: ReturnType<typeof readDeletedEvent>) => void;
    session: (change: ReturnType<typeof readSessionEvent>) => void;
    sessions: (snapshot: ReturnType<typeof readSessionsEvent>) => void;
    userMessages?: () => void;
  },
) {
  return subscribeEvents(source, {
    deleted: (event) => handlers.deleted(readDeletedEvent(event)),
    failure: (event) => reportSessionFailure(readFailureEvent(event)),
    restore(event) {
      const snapshot = readSessionsEvent(event);
      handlers.sessions(snapshot);
      restoreSessionConsole(snapshot.sessions);
    },
    session: (event) => handlers.session(readSessionEvent(event)),
    sessions: (event) => handlers.sessions(readSessionsEvent(event)),
    "user-messages": () => handlers.userMessages?.(),
    warning: (event) => reportBrowserWarning(readWarningEvent(event)),
  });
}
