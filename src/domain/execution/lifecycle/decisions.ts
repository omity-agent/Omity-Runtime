import type { ErrorDetails } from "../../../failures/details";
import { controlNotReady } from "../../../failures/rejections";
import type { Control, ControlCommand } from "../../session/control";
import { playback, type PlaybackState, stepAvailable } from "./playback";

export type RunEvent =
  | { kind: "begin" | "stepCompleted" | "finish"; runId: number }
  | { kind: "pause"; runId: number; error?: ErrorDetails };
export type ExecutionEvent =
  RunEvent | { kind: "command"; command: ControlCommand } | { kind: "recover" };

interface ExecutionState extends PlaybackState {
  runId: number | null;
}
interface Decision {
  control?: Control;
  run?: {
    id: number;
    status: "running" | "paused" | "done";
    error?: ErrorDetails | null;
  };
}
export function decideExecution(state: ExecutionState, event: ExecutionEvent): Decision {
  const { control, runId, runStatus } = state;
  if (event.kind === "command") {
    const next = playback[event.command].control;
    if (next === "step" && !stepAvailable(state)) {
      if (control === "step" && runStatus === "paused") {
        return {};
      }
      throw controlNotReady(next);
    }
    return next === control ? {} : { control: next };
  }
  if (event.kind === "recover") {
    if (runId === null) {
      return control === "step" ? { control: "pause" } : {};
    }
    return pause(state, runId);
  }
  if (event.runId !== runId) {
    throw controlNotReady(event.kind);
  }
  if (event.kind === "begin") {
    if (control === "pause") {
      throw controlNotReady(event.kind);
    }
    return runStatus === "running" ? {} : { run: { id: runId, status: "running", error: null } };
  }
  if (event.kind === "pause") {
    return pause(state, runId, event.error);
  }
  if (event.kind === "stepCompleted") {
    return control === "step" && runStatus === "running" ? pause(state, runId) : {};
  }
  if (event.kind !== "finish" || runStatus !== "running") {
    throw controlNotReady(event.kind);
  }
  return {
    control: control === "step" ? "pause" : undefined,
    run: { id: runId, status: "done", error: null },
  };
}
function pause({ control, runStatus }: PlaybackState, id: number, error?: ErrorDetails): Decision {
  return {
    control: control === "pause" ? undefined : "pause",
    run: runStatus === "paused" && !error ? undefined : { id, status: "paused", error },
  };
}
