import { localize } from "../../i18n";
import type { DisplayEvent } from "../projection";
type ToolDelta = Extract<DisplayEvent, { kind: "tool_call_delta" }>["value"];
export interface ToolPart {
  args: string;
  formal?: true;
  freeform?: boolean;
  id?: string;
  index: number;
  kind: "tool_call_delta";
  name: string;
  providerExecuted?: true;
}
export function beginToolPart(delta: ToolDelta): ToolPart {
  return {
    args: delta.argumentsText ?? delta.argumentsDelta ?? "",
    ...(delta.freeform ? { freeform: true } : {}),
    ...(delta.idDelta ? { id: delta.idDelta } : {}),
    index: delta.index,
    kind: "tool_call_delta",
    name: delta.nameDelta ?? "",
    ...(delta.providerExecuted ? { providerExecuted: true } : {}),
  };
}
export function extendToolPart(part: ToolPart, delta: ToolDelta) {
  if (part.index !== delta.index) {
    throw new Error(localize("diagnostics:transcript.streamPartIndexChanged"));
  }
  part.args = delta.argumentsText ?? part.args + (delta.argumentsDelta ?? "");
  part.freeform ??= delta.freeform;
  part.providerExecuted ??= delta.providerExecuted;
  if (delta.idDelta) {
    part.id = (part.id ?? "") + delta.idDelta;
  }
  part.name += delta.nameDelta ?? "";
}

export function streamCallKey(messageId: string, partId: string) {
  return `stream:${messageId}:${partId}`;
}
