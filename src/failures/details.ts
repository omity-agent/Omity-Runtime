import { isEqual, isError, isPlainObject, omit } from "es-toolkit";
import { serializeError } from "serialize-error";
import { z } from "zod";

import { structuredErrorNames, uninformativeCauseNames } from "./classification";
import { describeThrownValue, isErrorObject } from "./thrownValues";
type ErrorValue = z.infer<z.ZodJSONSchema>;
export interface ErrorDetails {
  name: string;
  message: string;
  cause?: ErrorDetails;
  details?: Record<string, ErrorValue>;
}
interface ErrorSummaryItem {
  name: string;
  message?: string;
  details?: Record<string, ErrorValue>;
}
interface ErrorSummary extends ErrorSummaryItem {
  causes?: ErrorSummaryItem[];
}
const isRecord: (value: unknown) => value is Record<string, unknown> = isPlainObject,
  errorValuesSchema = z.record(z.string(), z.json());
export const errorDetailsSchema: z.ZodType<ErrorDetails> = z.lazy(() =>
  z.strictObject({
    cause: errorDetailsSchema.optional(),
    details: errorValuesSchema.optional(),
    message: z.string(),
    name: z.string(),
  }),
);
const hiddenDetailKeys = ["pregelTaskId"] as const,
  structuralErrorKeys = ["name", "message", "stack", "cause", ...hiddenDetailKeys] as const;
export class RunFailure extends Error {
  constructor(readonly details: ErrorDetails) {
    super(details.message);
  }
}
export function captureError(error: unknown): ErrorDetails {
  if (error instanceof RunFailure) {
    return error.details;
  }
  const serialized = isErrorObject(error) ? serializeThrownObject(error) : undefined;
  if (!isError(error)) {
    return errorDetailsSchema.parse(describeThrownValue(error, serialized));
  }
  const captured = adaptSerializedError(isRecord(serialized) ? serialized : {}),
    { cause } = captured,
    status = captured.details?.["statusCode"];
  if (
    captured.name === "AI_APICallError" &&
    typeof status === "number" &&
    status >= 200 &&
    status < 300 &&
    (cause?.name === "AI_APICallError" || cause?.name === "ResponsesWebsocketError") &&
    cause.message.trim()
  ) {
    captured.message = cause.message;
  }
  return captured;
}
export function summarizeError(error: ErrorDetails): ErrorSummary {
  const root = summarizeLevel(error),
    causes: ErrorSummaryItem[] = [],
    embedded = embeddedErrorLevels(error);
  let current = error.cause;
  while (current) {
    const level = summarizeLevel(current),
      uninformative = !level.message && !level.details && uninformativeCauseNames.has(level.name);
    if (!uninformative && !embedded.some((value) => isEqual(value, level))) {
      causes.push(level);
    }
    embedded.push(...embeddedErrorLevels(current));
    current = current.cause;
  }
  return causes.length > 0 ? { ...root, causes } : root;
}
function serializeThrownObject(error: object): unknown {
  const serialized = serializeError(error),
    data =
      error instanceof SuppressedError
        ? {
            ...serialized,
            error: captureError(error.error),
            suppressed: captureError(error.suppressed),
          }
        : serialized;
  return JSON.parse(JSON.stringify(data));
}
function adaptSerializedError(
  serialized: Record<string, unknown>,
  inheritedRequest?: ErrorValue,
): ErrorDetails {
  const { cause, message, name } = serialized,
    { requestBodyValues, ...details } = errorValuesSchema.parse(
      omit(serialized, structuralErrorKeys),
    ),
    distinct = distinctRequestValue(requestBodyValues, inheritedRequest);
  if (distinct !== undefined) {
    details["requestBodyValues"] = distinct;
  }
  return {
    message: typeof message === "string" ? message : "Unknown error",
    name: typeof name === "string" ? name : "Error",
    ...(cause === undefined
      ? {}
      : {
          cause: adaptSerializedError(
            isRecord(cause) ? cause : serializeError(cause),
            requestBodyValues === undefined ? inheritedRequest : requestBodyValues,
          ),
        }),
    ...(Object.keys(details).length > 0 ? { details } : {}),
  };
}
function distinctRequestValue(value?: ErrorValue, previous?: ErrorValue): ErrorValue | undefined {
  if (previous === undefined) {
    return value;
  }
  if (isRecord(value) && isRecord(previous)) {
    const entries = Object.entries(value).flatMap(([key, field]) => {
      const distinct = distinctRequestValue(field, previous[key]);
      return distinct === undefined ? [] : [[key, distinct] as const];
    });
    return entries.length > 0 ? Object.fromEntries(entries) : undefined;
  }
  return isEqual(value, previous) ? undefined : value;
}
function summarizeLevel(error: ErrorDetails): ErrorSummaryItem {
  const details = omit(error.details ?? {}, hiddenDetailKeys);
  return {
    ...(Object.keys(details).length > 0 ? { details } : {}),
    ...(error.message.trim() && !structuredErrorNames.has(error.name)
      ? { message: error.message }
      : {}),
    name: error.name,
  };
}
function embeddedErrorLevels(error: ErrorDetails): unknown[] {
  if (error.name !== "ResponsesWebsocketError") {
    return [];
  }
  const attempts: unknown = error.details?.["attempts"],
    candidates: unknown[] = [error.details?.["eventError"]];
  if (Array.isArray(attempts)) {
    for (const attempt of attempts) {
      const value: unknown = attempt;
      if (isRecord(value)) {
        candidates.push(value["error"]);
      }
    }
  }
  const levels: unknown[] = [];
  for (const candidate of candidates) {
    if (isRecord(candidate)) {
      const causes: unknown = candidate["causes"],
        nested: unknown[] = Array.isArray(causes) ? causes : [];
      levels.push(omit(candidate, ["causes"]), ...nested);
    }
  }
  return levels;
}
