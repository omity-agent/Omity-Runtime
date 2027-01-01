import { localize } from "../../i18n";
import type { DisplayToolCall } from "../projection";
export class ToolCallIndex {
  private readonly positions = new Map<string, DisplayToolCall>();
  private readonly identities = new Map<string, DisplayToolCall>();
  add(call: DisplayToolCall) {
    if (call.messageId !== undefined) {
      this.positions.set(displayToolCallKey(call), call);
    }
    if (!this.identities.has(call.id) || !call.temporary) {
      this.identities.set(call.id, call);
    }
  }
  has(call: DisplayToolCall) {
    const positioned =
        call.messageId === undefined ? undefined : this.positions.get(displayToolCallKey(call)),
      identified = this.identities.get(call.id);
    return (
      (positioned !== undefined && sameToolCall(positioned, call)) ||
      (identified !== undefined && sameToolCall(identified, call))
    );
  }
}
function sameToolCall(a: DisplayToolCall, b: DisplayToolCall) {
  const samePosition =
      a.messageId !== undefined && a.messageId === b.messageId && a.index === b.index,
    bothFormal = !a.temporary && !b.temporary;
  if (bothFormal) {
    if (samePosition && a.id !== b.id) {
      throw new Error(
        localize("diagnostics:transcript.toolStreamCallIdConflict", {
          firstCallId: a.id,
          secondCallId: b.id,
        }),
      );
    }
    if (
      a.id === b.id &&
      !samePosition &&
      a.messageId &&
      b.messageId &&
      (a.inputText === undefined) === (b.inputText === undefined)
    ) {
      throw new Error(
        localize("diagnostics:transcript.formalCallMultipleStreams", { callId: a.id }),
      );
    }
  }
  if (a.id === b.id && (!a.temporary || !b.temporary)) {
    return true;
  }
  return samePosition;
}
function displayToolCallKey(call: DisplayToolCall) {
  return call.messageId
    ? `message:${call.messageId}:index:${call.index.toString()}`
    : `call:${call.id}`;
}
