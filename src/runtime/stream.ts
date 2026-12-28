import type { HostContext } from "./context";
import { ModelActivity } from "./stream/activity";
import { createStreamPartState } from "./stream/parts";
export interface StreamLogState {
  activity: ModelActivity;
  parts: ReturnType<typeof createStreamPartState>;
}
export function createStreamLogState(): StreamLogState {
  return {
    activity: new ModelActivity(),
    parts: createStreamPartState(),
  };
}
export function discardActiveStream(
  ctx: HostContext,
  state: StreamLogState,
  inputId: number,
  after: number,
) {
  ctx.db.discardStreamSegment(inputId, after);
  ctx.observer?.changed?.(ctx.sessionId);
  completeActiveStream(state);
}
export function completeActiveStream(state: StreamLogState) {
  state.activity = new ModelActivity();
  state.parts = createStreamPartState();
}
