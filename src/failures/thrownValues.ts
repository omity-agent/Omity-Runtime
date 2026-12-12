export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message || error.name : String(error);
}
export function isErrorObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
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
export function hasErrorCode(error: unknown, code: string) {
  return error instanceof Error && "code" in error && error.code === code;
}
export function describeThrownValue(value: unknown, serialized: unknown) {
  return {
    details: { value: nonErrorValue(value, serialized) },
    message: String(value),
    name: valueName(value),
  };
}
function nonErrorValue(value: unknown, serialized: unknown): unknown {
  if (value === null || ["string", "boolean"].includes(typeof value)) {
    return value;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : String(value);
  }
  if (typeof value === "bigint" || typeof value === "symbol") {
    return String(value);
  }
  if (value === undefined) {
    return "[undefined]";
  }
  if (typeof value === "function") {
    return `[Function ${value.name || "anonymous"}]`;
  }
  return serialized;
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
