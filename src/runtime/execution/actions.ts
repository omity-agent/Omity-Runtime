import { messageContentToText } from "../../domain/conversation/content";
import type { ExecutionResult } from "../../domain/conversation/messages";
import type { RunCursor, Transition } from "../../domain/execution/cursor";
import { agentPlan, toolPlan } from "../../domain/execution/hookPlan";
import type { ScheduledResponse } from "../../domain/execution/workflow/steps";
export function modelResult(
  { response, batches }: ScheduledResponse,

  outputs: RunCursor["outputs"],
): Transition {
  if (batches.length > 0) {
    return { next: { kind: "hooks", outputs, plan: toolPlan(response.id) } };
  }
  return {
    messages: [response],
    next:
      response.rawFinishReason === "pause_turn"
        ? { kind: "model", outputs }
        : {
            kind: "hooks",
            plan: agentPlan("after", [response.id], messageContentToText(response)),
            outputs,
          },
  };
}
export function toolResults(
  cursor: Extract<RunCursor, { kind: "tools" }>,
  results: ExecutionResult[],
  collect: boolean,
): Transition {
  return {
    completedRequestId: cursor.requestId,
    messages: results.map((result) => result.message),
    next: {
      kind: "hooks",
      outputs: collect
        ? [...(cursor.outputs ?? []), ...results.map((result) => result.message.id)]
        : undefined,
      plan: { ...cursor.plan, sourceIndex: 0, hookIndex: 0, when: "after" },
    },
  };
}
