import { localize } from "../../../i18n/server";
import type {
  AssistantMessage,
  ConversationMessage,
  ExecutionResult,
  ToolCall,
} from "../../conversation/messages";
import type { RunCursor } from "../cursor";
import { scheduleResponse } from "../hookPlan";
import type { WorkflowHooks } from "./planner";
import type { StepStore, WorkflowKey } from "./steps";
import { hookResult, modelResult, toolResults, type Transition } from "./transitions";

interface Effects {
  model(history: ConversationMessage[]): Promise<AssistantMessage>;
  toolActivity(): void;
  startTools(calls: ToolCall[]): void;
  startHook(call: ToolCall): void;
  invoke(call: ToolCall, signal: AbortSignal): Promise<ExecutionResult>;
}
export type Operation = (effects: Effects, signal: AbortSignal) => Promise<Transition>;

export async function executeOperation(
  store: StepStore,
  key: WorkflowKey,
  cursor: Extract<RunCursor, { kind: "model" | "hook" | "tools" }>,
  history: ConversationMessage[],
  policy: { parallel: boolean; hooks: WorkflowHooks },
  effects: Effects,
  signal: AbortSignal,
): Promise<Transition> {
  const contextSize = history.length;
  if (cursor.kind === "model") {
    const lease = store.claimStep({ ...key, slot: "model" }, { kind: "model", contextSize });
    if (lease.completed) {
      if (!("response" in lease.completed))
        throw new Error(localize("database:execution.progressConflict"));
      return modelResult(lease.completed, cursor.outputs);
    }
    const response = await effects.model(history);
    signal.throwIfAborted();
    const outcome = scheduleResponse(response, policy.parallel);
    store.completeStep(lease, outcome, false);
    return modelResult(outcome, cursor.outputs);
  }
  effects.toolActivity();
  const visible = cursor.kind === "tools" || cursor.mode === "takeover",
    calls = cursor.kind === "tools" ? cursor.calls : [cursor.call],
    claims = calls.map((call) => ({
      call,
      lease: store.claimStep(
        { ...key, slot: call.toolCallId },
        {
          kind: cursor.kind === "tools" ? "tool" : "hook",
          call,
          contextSize,
          hookId: cursor.kind === "hook" ? cursor.hookId : undefined,
        },
      ),
    })),
    pending = claims.filter(({ lease }) => !lease.completed).map(({ call }) => call);
  if (cursor.kind === "tools") effects.startTools(pending);
  else if (visible && pending.length) effects.startHook(cursor.call);

  const batch = new AbortController(),
    combined = AbortSignal.any([signal, batch.signal]),
    tasks = claims.map(async ({ call, lease }) => {
      if (lease.completed) {
        if (
          !("message" in lease.completed) ||
          lease.completed.message.toolCallId !== call.toolCallId
        )
          throw new Error(localize("database:execution.progressConflict"));
        return lease.completed;
      }
      const output = await effects.invoke(call, combined);
      store.completeStep(lease, output, visible);
      return output;
    });
  try {
    const results = await Promise.all(tasks);
    return cursor.kind === "hook"
      ? hookResult(cursor, results[0]!)
      : toolResults(cursor, results, policy.hooks.enabled);
  } catch (error) {
    batch.abort(error);
    await Promise.allSettled(tasks);
    throw error;
  }
}
