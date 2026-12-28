import { isError, isJSONValue } from "es-toolkit";
import { isObjectLike } from "es-toolkit/compat";

export function errorMessage(error: unknown) {
  return isError(error) ? error.message || error.name : String(error);
}
export function isErrorObject(value: unknown): value is Record<string, unknown> {
  return isObjectLike(value);
}
export function* errorChain(
  error: unknown,
  related: (current: Record<string, unknown>) => unknown[],
) {
  const pending = [error],
    visited = new Set<object>();
  while (pending.length > 0) {
    const current = pending.pop();
    if (!isErrorObject(current) || visited.has(current)) {
      continue;
    }
    visited.add(current);
    yield current;
    pending.push(current["cause"]);
    for (const nested of related(current)) {
      pending.push(nested);
    }
  }
}
export function errorCode(value: unknown) {
  return isErrorObject(value) && "code" in value ? value["code"] : undefined;
}
export function hasErrorCode(error: unknown, code: string) {
  return isError(error) && errorCode(error) === code;
}
export function describeThrownValue(value: unknown, serialized: unknown) {
  const message = String(value);
  return {
    details: { value: isErrorObject(value) ? serialized : scalarDetail(value, message) },
    message,
    name: valueName(value),
  };
}
function scalarDetail(value: unknown, message: string): unknown {
  if (value === undefined) {
    return "[undefined]";
  }
  if (typeof value === "function") {
    return `[Function ${value.name || "anonymous"}]`;
  }
  return isJSONValue(value) ? value : message;
}
function valueName(value: unknown) {
  if (value === null) {
    return "null";
  }
  if (typeof value !== "object") {
    return typeof value;
  }
  const { constructor } = value;
  return typeof constructor === "function" && constructor.name ? constructor.name : "Object";
}
