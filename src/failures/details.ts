import { isEqual, isPlainObject as isRecord, omit } from "es-toolkit";
import { serializeError } from "serialize-error";
import { z } from "zod";

import { structuredErrorNames, uninformativeCauseNames } from "./classification";
import { describeThrownValue } from "./thrownValues";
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
const errorValueSchema = z.json();
export const errorDetailsSchema: z.ZodType<ErrorDetails> = z.lazy(() =>
  z.strictObject({
    cause: errorDetailsSchema.optional(),
    details: z.record(z.string(), errorValueSchema).optional(),
    message: z.string(),
    name: z.string(),
  }),
);
const errorValuesSchema = z.record(z.string(), errorValueSchema),
  hiddenDetailKeys = ["pregelTaskId"] as const,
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
  const serializedError: unknown =
      error instanceof SuppressedError
        ? {
            ...serializeError(error),
            error: captureError(error.error),
            suppressed: captureError(error.suppressed),
          }
        : serializeError(error),
    json = JSON.stringify(serializedError),
    serialized: unknown = JSON.parse(json);
  if (!(error instanceof Error)) {
    return errorDetailsSchema.parse(describeThrownValue(error, serialized));
  }
  const captured = errorDetailsSchema.parse(
      adaptSerializedError(isRecord(serialized) ? serialized : {}),
    ),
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
function adaptSerializedError(
  serialized: Record<string, unknown>,
  inherited: Record<string, ErrorValue> = {},
): ErrorDetails {
  const { cause } = serialized,
    parsedDetails = errorValuesSchema.parse(omit(serialized, structuralErrorKeys)),
    { requestBodyValues } = parsedDetails,
    details =
      requestBodyValues === undefined
        ? parsedDetails
        : {
            ...omit(parsedDetails, ["requestBodyValues"]),
            ...distinctRequestFields({ requestBodyValues }, inherited),
          };
  return {
    message: typeof serialized["message"] === "string" ? serialized["message"] : "Unknown error",
    name: typeof serialized["name"] === "string" ? serialized["name"] : "Error",
    ...(cause === undefined
      ? {}
      : {
          cause: adaptSerializedError(isRecord(cause) ? cause : serializeError(cause), {
            ...inherited,
            ...parsedDetails,
          }),
        }),
    ...(Object.keys(details).length > 0 ? { details } : {}),
  };
}
function distinctRequestFields(
  details: Record<string, ErrorValue>,
  inherited: Record<string, ErrorValue>,
): Record<string, ErrorValue> {
  return Object.fromEntries(
    Object.entries(details).flatMap(([key, value]) => {
      const previous = inherited[key];
      if (key in inherited && isEqual(value, previous)) {
        return [];
      }
      if (
        isRecord(value) &&
        isRecord(previous) &&
        !Array.isArray(value) &&
        !Array.isArray(previous)
      ) {
        const nested = distinctRequestFields(value, previous);
        return Object.keys(nested).length > 0 ? [[key, nested]] : [];
      }
      return [[key, value]];
    }),
  );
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
