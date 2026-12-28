import { attempt } from "es-toolkit";
import isNetworkError from "is-network-error";

import { localize } from "../i18n/server";
import {
  nonRetryableApiErrorTypes,
  retryableApiErrorTypes,
  retryableCodes,
  retryableHttpStatuses,
  retryableMessages,
  retryableNames,
} from "./classification";
import { errorChain, isErrorObject } from "./thrownValues";
export class ModelEmptyResponseError extends Error {
  override readonly name = "ModelEmptyResponseError";
  constructor() {
    super(localize("runtime:model.outputMissing"));
  }
}
export function isRetryableModelError(error: unknown): boolean {
  let retryable = false;
  for (const current of errorChain(error, modelErrorFields)) {
    const { type, name } = current;
    if (typeof type === "string" && nonRetryableApiErrorTypes.has(type)) {
      return false;
    }
    if (typeof name === "string" && retryableNames.has(name)) {
      const { details } = current,
        metadata = isErrorObject(details) ? details : current;
      if (metadata["isRetryable"] === false) {
        return false;
      }
      retryable = true;
    }
    const { code, status, message } = current;
    retryable ||=
      isNetworkError(current) ||
      current["isRetryable"] === true ||
      (typeof type === "string" && retryableApiErrorTypes.has(type)) ||
      (typeof code === "string" && retryableCodes.has(code)) ||
      (typeof status === "number" && retryableHttpStatuses.has(status)) ||
      (typeof message === "string" && retryableMessages.has(message));
  }
  return retryable;
}
function modelErrorFields(current: Record<string, unknown>) {
  return [
    current["error"],
    current["details"],
    current["data"],
    current["value"],
    current["response"],
    parseResponseBody(current["responseBody"]),
  ];
}
function parseResponseBody(responseBody: unknown): unknown {
  if (typeof responseBody !== "string" || !responseBody) {
    return undefined;
  }
  return attempt<unknown>(() => JSON.parse(responseBody))[1];
}
