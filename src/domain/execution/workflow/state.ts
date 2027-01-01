import type { Control } from "../../session/control";
import type { RunCursor } from "../cursor";
import type { RunStore } from "../runStore";
import type { WorkflowKey } from "./steps";
import type { Transition } from "./transitions";

export interface WorkflowState {
  key: WorkflowKey;
  cursor: RunCursor;
  stepped?: "model" | "tools";
}

export function nextAction(
  { key, cursor, stepped }: WorkflowState,
  control: Control,
  store: Pick<RunStore, "pendingInputs" | "hasStepOutcome">,
) {
  const reached =
    control === "step" &&
    ((cursor.kind === "model" && stepped !== undefined) ||
      (cursor.kind === "tools" && stepped === "model"));
  if (control === "pause" || reached) return { kind: "wait", reached } as const;

  if (
    cursor.kind === "model" ||
    (cursor.kind === "hooks" && cursor.plan.kind === "agent" && cursor.plan.when === "after")
  ) {
    const inputs = store.pendingInputs(key.sessionId);
    if (
      inputs.length &&
      !(cursor.kind === "model" && store.hasStepOutcome({ ...key, slot: "model" }))
    ) {
      return { kind: "accept", inputs } as const;
    }
  }
  return cursor;
}

export function committedState(
  { key, cursor, stepped }: WorkflowState,
  control: Control,
  { version, transition }: { version: number; transition: Transition },
): WorkflowState {
  const operation =
    !transition.inputs && (cursor.kind === "model" || cursor.kind === "tools")
      ? cursor.kind
      : undefined;
  return {
    key: { ...key, version },
    cursor: transition.next,
    stepped: control === "step" ? (stepped ?? operation) : undefined,
  };
}
