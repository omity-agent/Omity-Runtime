import isNetworkError from "is-network-error";

import {
  nonRetryableApiErrorTypes,
  retryableApiCodes,
  retryableApiErrorTypes,
  retryableCodes,
  retryableHttpStatuses,
  retryableMessages,
  retryableNames,
} from "../failures/classification";
import { errorChain, isErrorObject } from "../failures/thrownValues";
import { localize } from "../i18n/server";
export class ModelEmptyResponseError extends Error {
  override readonly name = "ModelEmptyResponseError";
  constructor() {
    super(localize("runtime:model.outputMissing"));
  }
}
export function isRetryableModelError(error: unknown): boolean {
  let retryable = false;
  for (const current of errorChain(error, modelErrorFields)) {
    retryable ||= isNetworkError(current) || current["isRetryable"] === true;
    const { type } = current;
    if (typeof type === "string") {
      if (nonRetryableApiErrorTypes.has(type)) {
        return false;
      }
      if (retryableApiErrorTypes.has(type)) {
        retryable = true;
      }
    }
    const { name } = current;
    if (typeof name === "string" && retryableNames.has(name)) {
      const metadata = isErrorObject(current["details"]) ? current["details"] : current;
      if (metadata["isRetryable"] === false) {
        return false;
      }
      retryable = true;
    }
    const { code } = current;
    if (typeof code === "string" && (retryableCodes.has(code) || retryableApiCodes.has(code))) {
      retryable = true;
    }
    const { status } = current;
    if (typeof status === "number" && retryableHttpStatuses.has(status)) {
      retryable = true;
    }
    const { message } = current;
    if (typeof message === "string" && retryableMessages.has(message)) {
      retryable = true;
    }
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
  try {
    return JSON.parse(responseBody);
  } catch {
    return undefined;
  }
}
