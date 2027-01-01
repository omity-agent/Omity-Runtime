import { isRetryableModelError } from "../../../failures/modelRetry";
import { localize } from "../../../i18n/server";
import type { Control, QueuedInput } from "../../session/control";
import type { HookPlanning, RunStore } from "../runStore";
import { executeOperation, type Operation } from "./dispatch";
import { advanceHooks, type WorkflowHooks } from "./planner";
import { committedState, nextAction, type WorkflowState } from "./state";
import { acceptInputs, type Transition } from "./transitions";

interface WorkflowHost {
  hooks: WorkflowHooks;
  parallel: boolean;
  stopping(): boolean;
  resume(): Promise<boolean>;
  stepCompleted(): void;
  accepted(inputIds: number[]): void;
  perform(operation: Operation): Promise<Transition | undefined>;
  retry(error: unknown, attempt: number): Promise<void>;
}

export async function runWorkflow(
  store: RunStore,
  sessionId: string,
  input: QueuedInput,
  host: WorkflowHost,
) {
  const { runId } = input,
    saved = store.readProgress(runId),
    history = store.history(sessionId);
  if (saved && saved.transcriptRevision < store.transcriptRevision(sessionId)) {
    store.discardStreamSegment(input.id, saved.transcriptRevision);
  }

  let state: WorkflowState = {
      key: { sessionId, runId, version: saved?.version ?? 0 },
      cursor: saved?.action ?? { kind: "model" },
    },
    retries = 0;

  function advance(control: Control, decide: (context: HookPlanning) => Transition) {
    const committed = store.checkpoint(state.key, decide);
    state = committedState(state, control, committed);
    if (committed.transition.messages) history.push(...committed.transition.messages);
  }

  while (!host.stopping()) {
    const control = store.control(sessionId),
      current = nextAction(state, control, store);
    if (current.kind === "wait") {
      if (current.reached && store.transition(sessionId, { kind: "stepCompleted", runId }))
        host.stepCompleted();
      if (!(await host.resume())) break;
      state = { ...state, stepped: undefined };
      continue;
    }
    if (current.kind === "done") {
      if (!current.reply) throw new Error(localize("runtime:run.finalTextMissing"));
      store.transition(sessionId, { kind: "finish", runId, version: state.key.version });
      return current.reply;
    }
    if (current.kind === "accept") {
      advance(control, () => acceptInputs(sessionId, current.inputs));
      host.accepted(current.inputs.map((item) => item.id));
      continue;
    }
    if (current.kind === "hooks") {
      advance(control, (context) => advanceHooks(current, host.hooks, runId, context));
      continue;
    }

    let result: Transition | undefined;
    try {
      result = await host.perform((effects, signal) =>
        executeOperation(store, state.key, current, history, host, effects, signal),
      );
    } catch (error) {
      if (current.kind !== "model" || !isRetryableModelError(error)) throw error;
      retries += 1;
      await host.retry(error, retries);
      continue;
    }
    if (!result) {
      state = { ...state, stepped: undefined };
      continue;
    }
    advance(control, () => result);
    retries = 0;
  }
  return undefined;
}
