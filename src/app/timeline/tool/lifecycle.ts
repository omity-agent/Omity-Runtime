import type { FileLinkSet } from "../../../fileLinks/types";
import { linksFor } from "../build/fileLinks";
import type {
  DisplayEvent,
  DisplayToolCall,
  DisplayToolOutput,
  TimelinePart,
} from "../contracts/projection";
type ToolLifecycle = { phase: "running" } | { output: DisplayToolOutput; phase: "completed" };
export function toolCallLifecycle(events: DisplayEvent[], outputs: Map<string, DisplayToolOutput>) {
  const phases = new Map<string, ToolLifecycle>();
  for (const event of events) {
    if (event.kind === "tool_started") {
      phases.set(event.value, { phase: "running" });
    }
    if (event.kind === "tool_finished") {
      phases.set(event.value.callId, { output: event.value.output, phase: "completed" });
    }
  }
  for (const [callId, output] of outputs) {
    phases.set(callId, { output, phase: "completed" });
  }
  return phases;
}
export type ToolStates = ReturnType<typeof toolCallLifecycle>;
export function toolTimelinePart(
  call: DisplayToolCall,
  key: string,
  initial: "pending" | "streaming",
  lifecycle: ToolStates,
  fileLinks: FileLinkSet[],
): Extract<TimelinePart, { type: "tool" }> {
  const state = lifecycle.get(call.id),
    part = {
      call: { ...call, ...linksFor(fileLinks, call.id, "tool_input") },
      key,
      type: "tool" as const,
    };
  return state?.phase === "completed"
    ? {
        ...part,
        output: { ...state.output, ...linksFor(fileLinks, call.id, "tool_output") },
        phase: "completed",
      }
    : { ...part, phase: state?.phase ?? initial };
}
