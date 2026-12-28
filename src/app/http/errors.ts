import { DomainError, type DomainErrorCode } from "../../failures/domain";
import type { McpLoadDetails } from "../../failures/mcpDiagnostics";
import { isRetryableModelError } from "../../failures/modelRetry";
import { isTerminalErrorSuppressed } from "../../failures/output";
import { errorMessage } from "../../failures/thrownValues";
import { McpLoadError } from "../../infrastructure/mcp/failures/reportConstruction";
type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 413 | 429 | 500 | 503;
type ApiErrorCode =
  | DomainErrorCode
  | "AUTH_INVALID"
  | "AUTH_NOT_CONFIGURED"
  | "AUTH_REQUIRED"
  | "BAD_REQUEST"
  | "LOCAL_ONLY"
  | "NOT_FOUND"
  | "PAYLOAD_TOO_LARGE"
  | "RATE_LIMITED"
  | "MCP_LOAD_FAILED"
  | "INTERNAL_ERROR";
const domainStatuses: Record<DomainErrorCode, ErrorStatus> = {
  ASK_USER_ANSWER_INVALID: 400,
  ATTACHMENT_INVALID: 400,
  ATTACHMENT_TOO_LARGE: 413,
  BUILT_IN_SELECTION_INVALID: 400,
  CONTROL_NOT_READY: 409,
  FORK_MESSAGE_NOT_FOUND: 404,
  FORK_POINT_INVALID: 409,
  HOOK_SELECTION_INVALID: 400,
  HOST_LEASE_CONFLICT: 409,
  INPUT_CLAIM_CONFLICT: 409,
  MCP_SELECTION_INVALID: 400,
  PROMPT_SELECTION_INVALID: 400,
  SESSION_CONFLICT: 409,
  SESSION_NOT_FOUND: 404,
  SESSION_PROFILE_BUSY: 409,
  TOOL_NOT_RUNNING: 409,
};
export class HttpError extends Error {
  readonly code: ApiErrorCode;
  constructor(
    readonly status: ErrorStatus,
    message: string,
    code?: ApiErrorCode,
    readonly details?: McpLoadDetails,
  ) {
    super(message);
    this.name = "HttpError";
    this.code = code ?? httpCode(status);
  }
}
export function errorResponse(error: unknown) {
  const normalized = normalizeError(error);
  if (
    normalized.status === 500 &&
    !isTerminalErrorSuppressed(error) &&
    !isRetryableModelError(error)
  ) {
    console.error(error);
  }
  return {
    body: {
      error: {
        code: normalized.code,
        ...(normalized.details ? { details: normalized.details } : {}),
        message: normalized.message,
      },
    },
    status: normalized.status,
  };
}
function normalizeError(error: unknown) {
  if (error instanceof HttpError) {
    return error;
  }
  if (error instanceof DomainError) {
    return new HttpError(domainStatuses[error.code], error.message, error.code);
  }
  if (error instanceof McpLoadError) {
    return new HttpError(500, error.message, error.code, error.details);
  }
  return new HttpError(500, errorMessage(error), "INTERNAL_ERROR");
}
function httpCode(status: ErrorStatus): ApiErrorCode {
  if (status === 400) {
    return "BAD_REQUEST";
  }
  if (status === 404) {
    return "NOT_FOUND";
  }
  if (status === 413) {
    return "PAYLOAD_TOO_LARGE";
  }
  return "INTERNAL_ERROR";
}
