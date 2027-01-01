import { messageContentToText } from "../../conversation/content";
import {
  type ConversationMessage,
  type ExecutionResult,
  inputMessageId,
  userMessage,
} from "../../conversation/messages";
import type { QueuedInput } from "../../session/control";
import type { RunCursor } from "../cursor";
import { agentPlan, toolPlan } from "../hookPlan";
import type { ScheduledResponse } from "./steps";

export type Transition = { next: RunCursor } & (
  | { inputs: QueuedInput[]; messages: ConversationMessage[]; completedRequestId?: never }
  | { inputs?: never; messages?: ConversationMessage[]; completedRequestId?: string }
);
export function inputMessage(sessionId: string, { content, id }: QueuedInput) {
  return userMessage(content, inputMessageId(sessionId, id));
}
export function acceptInputs(sessionId: string, inputs: QueuedInput[]): Transition {
  const messages = inputs.map((item) => inputMessage(sessionId, item));
  return {
    inputs,
    messages,
    next: {
      kind: "hooks",
      plan: agentPlan(
        "before",
        messages.map((m) => m.id),
      ),
    },
  };
}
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
export function hookResult(
  cursor: Extract<RunCursor, { kind: "hook" }>,
  output: ExecutionResult,
): Transition {
  return {
    completedRequestId: cursor.requestId,
    messages: cursor.mode === "takeover" ? [output.message] : undefined,
    next: {
      kind: "hooks",
      outputs: [...(cursor.outputs ?? []), output.message.id],
      plan: cursor.plan,
    },
  };
}
