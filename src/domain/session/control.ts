import { z } from "zod";
export const controlSchema = z.enum(["running", "step", "pause", "cancel", "pause_cancel"]),
  controlCommandSchema = z.enum([
    ...controlSchema.exclude(["pause_cancel"]).options,
    "force_pause",
  ]),
  sessionStatusSchema = z.enum([
    "tool",
    "waiting",
    "streaming",
    "idle",
    "pausing",
    "paused",
    "stepping",
    "error",
  ]),
  runStatusSchema = z.enum(["pending", "running", "paused", "done", "canceled"]);
export type Control = z.infer<typeof controlSchema>;
export type ControlCommand = z.infer<typeof controlCommandSchema>;
export type PlaybackControl = Exclude<ControlCommand, "cancel">;
export type SessionStatus = z.infer<typeof sessionStatusSchema>;
export type HostActivity = Extract<SessionStatus, "tool" | "waiting" | "streaming" | "idle">;
export type RunStatus = z.infer<typeof runStatusSchema>;
export function isRunningStatus(status: SessionStatus | undefined) {
  return (
    status === "waiting" ||
    status === "streaming" ||
    status === "pausing" ||
    status === "stepping" ||
    status === "tool"
  );
}
export interface QueuedInput {
  id: number;
  runId: number;
  content: string;
  status: RunStatus;
  userMessageId: number | null;
}
