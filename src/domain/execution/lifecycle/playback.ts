import type { ErrorDetails } from "../../../failures/details";
import type {
  Control,
  ControlCommand,
  HostActivity,
  RunStatus,
  SessionStatus,
} from "../../session/control";

export const playback = {
  running: { control: "running", children: "awaited", interrupt: false },
  step: { control: "step", children: "none", interrupt: false },
  pause: { control: "pause", children: "active", interrupt: false },
  force_pause: { control: "pause", children: "active", interrupt: true },
} as const satisfies Record<
  ControlCommand,
  {
    control: Control;
    children: "awaited" | "none" | "active";
    interrupt: boolean;
  }
>;

export function inheritedControl(parent: Control) {
  return parent === "pause" ? "pause" : "running";
}

export interface PlaybackState {
  control: Control;
  runStatus: RunStatus | null;
}

export function stepAvailable({ control, runStatus }: PlaybackState) {
  return runStatus === "paused" && control !== "step";
}

interface HostState {
  activity: HostActivity;
  error: ErrorDetails | null;
  waitingOnPausedChild: () => boolean;
}

export function projectPlayback(
  session: PlaybackState & { error: ErrorDetails | null },
  host: HostState,
) {
  const error = host.error ?? (session.runStatus === "paused" ? session.error : null);
  return {
    error,
    status: sessionStatus(session, host, error),
    stepAvailable: stepAvailable(session),
  };
}

function sessionStatus(
  { control, runStatus }: PlaybackState,
  host: HostState,
  error: ErrorDetails | null,
): SessionStatus {
  if (host.error) {
    return "error";
  }
  if (control === "step" && runStatus !== null) {
    return "stepping";
  }
  if (error) {
    return "error";
  }
  if (control === "pause") {
    return runStatus === "running" && !host.waitingOnPausedChild() ? "pausing" : "paused";
  }
  if (runStatus === "paused") {
    return "paused";
  }
  if (runStatus === null) {
    return "idle";
  }
  return runStatus === "pending" || host.activity === "idle" ? "waiting" : host.activity;
}
