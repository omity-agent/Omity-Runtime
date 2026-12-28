import type { QueryClient } from "@tanstack/react-query";

import type { SessionInfo } from "../../../contracts/events";
import { isRunningStatus, type PlaybackControl } from "../../../domain/session/control";
import { setControl, setSessionProfile } from "./client";
import { reportError } from "./errors";
import { sessionDirectory } from "./events/sessionDirectory";
export function createProfileChangeHandler(options: {
  activeSession?: SessionInfo;
  pendingFork: boolean;
  profileChangePending: boolean;
  queryClient: QueryClient;
  setProfileChangePending: (pending: boolean) => void;
}) {
  return async (profile?: string) => {
    if (
      !options.activeSession ||
      options.pendingFork ||
      options.profileChangePending ||
      isRunningStatus(options.activeSession.status)
    ) {
      return;
    }
    options.setProfileChangePending(true);
    try {
      const result = await setSessionProfile(options.activeSession.id, profile);
      sessionDirectory(options.queryClient).apply(result);
    } catch (error) {
      reportError(error);
    } finally {
      options.setProfileChangePending(false);
    }
  };
}
export function createControlChangeHandler(options: {
  activeSessionId?: string;
  controlPendingFork: (control: PlaybackControl) => Promise<void>;
  pendingFork: boolean;
}) {
  return async (control: PlaybackControl) => {
    if (options.pendingFork) {
      await options.controlPendingFork(control);
      return;
    }
    if (options.activeSessionId) {
      await setControl(options.activeSessionId, control);
    }
  };
}
