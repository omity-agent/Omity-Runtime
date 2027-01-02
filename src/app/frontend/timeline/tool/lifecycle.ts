import type {
  DisplayEvent,
  DisplayToolCall,
  DisplayToolOutput,
  TimelinePart,
  ToolCallPhase,
} from "../projection";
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
  initial: Exclude<ToolCallPhase, ToolLifecycle["phase"]>,
  lifecycle: ToolStates,
  batch?: Extract<TimelinePart, { type: "tool" }>["batch"],
): Extract<TimelinePart, { type: "tool" }> {
  const state = lifecycle.get(call.id),
    part = {
      batch,
      call,
      key,
      type: "tool" as const,
    };
  return state?.phase === "completed"
    ? {
        ...part,
        output: state.output,
        phase: "completed",
      }
    : { ...part, phase: state?.phase ?? initial };
}
