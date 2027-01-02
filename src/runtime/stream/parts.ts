import { randomUUID } from "node:crypto";

import {
  createReasoningStreamState,
  type ReasoningStreamState,
} from "../../domain/conversation/reasoning";
type SequentialPartKind = "assistant_reasoning_delta" | "assistant_text_delta";
interface StreamPartState {
  messageId: string;
  nextPart: number;
  reasoning: ReasoningStreamState;
  sequential?: { id: string; kind: SequentialPartKind };
  tools: Map<
    string,
    {
      index: number;
      inputComplete: boolean;
      partId: string;
      phase: "anonymous" | "identified" | "confirmed";
    }
  >;
}
export function createStreamPartState(): StreamPartState {
  return {
    messageId: randomUUID(),
    nextPart: 0,
    reasoning: createReasoningStreamState(),
    tools: new Map(),
  };
}
export function sequentialPart(state: StreamPartState, kind: SequentialPartKind) {
  if (state.sequential?.kind === kind) {
    return state.sequential.id;
  }
  const id = allocatePart(state);
  state.sequential = { id, kind };
  return id;
}
export function toolPart(state: StreamPartState, callId: string) {
  state.sequential = undefined;
  return state.tools.getOrInsertComputed(callId, () => ({
    index: state.tools.size,
    inputComplete: false,
    partId: allocatePart(state),
    phase: "anonymous",
  }));
}
function allocatePart(state: StreamPartState) {
  const id = `part-${state.nextPart.toString()}`;
  state.nextPart += 1;
  return id;
}
