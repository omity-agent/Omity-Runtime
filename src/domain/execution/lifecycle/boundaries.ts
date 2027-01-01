import type { Control } from "../../session/control";
import type { RunCursor } from "../cursor";

export function acceptsInputs(cursor: RunCursor) {
  return (
    cursor.kind === "model" ||
    (cursor.kind === "hooks" && cursor.plan.kind === "agent" && cursor.plan.when === "after")
  );
}

export class StepBoundary {
  private completed?: "model" | "tools";

  record(control: Control, operation: "model" | "tools" | "hook") {
    if (control === "step" && operation !== "hook") {
      this.completed ??= operation;
    }
  }

  reached(control: Control, next: RunCursor["kind"]) {
    if (control !== "step") {
      this.reset();
      return false;
    }
    return (
      (next === "model" || next === "tools") &&
      (this.completed === "model" || (this.completed === "tools" && next === "model"))
    );
  }

  reset() {
    this.completed = undefined;
  }
}
