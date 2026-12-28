import type { SessionFailure, SessionInfo } from "../../../../contracts/events";
import type { ModelRetryWarning } from "../../../../domain/execution/retryWarning";
import { summarizeError } from "../../../../failures/details";
import { localize } from "../../i18n";
export function restoreSessionConsole(sessions: SessionInfo[]) {
  for (const session of sessions) {
    if (session.error) {
      console.info(localize("diagnostics:session.restoredFailure"), {
        error: summarizeError(session.error),
        sessionId: session.id,
      });
    }
  }
}
export function reportSessionFailure(failure: SessionFailure) {
  console.error(localize("diagnostics:session.failure"), {
    error: summarizeError(failure.error),
    sessionId: failure.sessionId,
  });
}
export function reportBrowserWarning(warning: ModelRetryWarning) {
  console.warn(warning.message, {
    ...warning.details,
    error: summarizeError(warning.details.error),
  });
}
