import type { HostContext } from "./context";
import { createStreamPartState } from "./stream/parts";
export interface StreamLogState {
  modelResponding: boolean;
  parts: ReturnType<typeof createStreamPartState>;
}
export function createStreamLogState(): StreamLogState {
  return {
    modelResponding: false,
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
  state.modelResponding = false;
  state.parts = createStreamPartState();
}
