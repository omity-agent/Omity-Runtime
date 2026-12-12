import type { ToolCall } from "@langchain/core/messages";
import { isPlainObject as isRecord } from "es-toolkit";

import { localize } from "../../i18n/server";
export function rawFreeformInput(input: unknown) {
  if (isRecord(input) && typeof input["input"] === "string") {
    return input["input"];
  }
  if (typeof input === "string") {
    return input;
  }
  throw new Error(localize("runtime:tool.freeformInputMissing"));
}
export function freeformCallInput(call: ToolCall) {
  return isFreeformCall(call) ? rawFreeformInput(call.args) : undefined;
}
export function isFreeformCall(call: ToolCall) {
  return Reflect.get(call, "isCustomTool") === true;
}
export function displayToolInput(value: unknown): unknown {
  return isRecord(value) && Object.hasOwn(value, "arguments") && Object.hasOwn(value, "call_id")
    ? value["arguments"]
    : value;
}
export function toolValueText(input: unknown): string {
  const serialized: unknown = typeof input === "string" ? input : JSON.stringify(input);
  if (typeof serialized !== "string") {
    throw new TypeError(localize("application:timeline.toolInputNotSerializable"));
  }
  return serialized;
}
