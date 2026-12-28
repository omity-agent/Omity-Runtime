import { createOpenAI } from "@ai-sdk/openai";
import { MockLanguageModelV4 } from "ai/test";

import { textResponse } from "./agentFixture";
import { eventStream } from "./modelEndpoint";
const upstreamError = {
    code: "basispoints_upstream_error",
    message:
      "Excel BPS rejected this request (Invalid 'input[4].id': 'fc_omity-hook:example'. Expected an ID that contains letters, numbers, underscores, or dashes, but this value contained additional characters.); account scheduling was not changed",
    param: "",
    type: "invalid_request_error",
  },
  overloadError = {
    code: "server_error",
    message: "Our servers are currently overloaded. Please try again later.",
    type: "service_unavailable_error",
  },
  invalidError = {
    code: "invalid_request",
    message: "Invalid request",
    type: "invalid_request_error",
  },
  usageLimitEvent = {
    error: {
      eligible_promo: null,
      limit_window_minutes: 300,
      message: "The usage limit has been reached",
      plan_type: "plus",
      resets_at: 1_791_720_178,
      resets_in_seconds: 8783,
      type: "usage_limit_reached",
    },
    status_code: 429,
    type: "error",
  },
  invalidEvent = {
    code: "invalid_request",
    message: "Invalid request",
    param: null,
    sequence_number: 1,
    status_code: 400,
    type: "error",
  };
export const websocketFailures = [
  {
    errorDetails: { close: { code: 1006, wasClean: false }, phase: "stream" },
    errorName: "ResponsesWebsocketError",
    event: undefined,
    message: undefined,
    name: "an abnormal WebSocket disconnection",
    retryable: true,
  },
  {
    errorDetails: { data: usageLimitEvent, isRetryable: false, statusCode: 429 },
    errorName: "AI_APICallError",
    event: usageLimitEvent,
    message: usageLimitEvent.error.message,
    name: "a Codex usage-limit error event",
    retryable: false,
  },
  {
    errorDetails: { data: invalidEvent, isRetryable: false, statusCode: 400 },
    errorName: "AI_APICallError",
    event: invalidEvent,
    message: invalidEvent.message,
    name: "a top-level Responses error event",
    retryable: false,
  },
];
function scenario(name: string, response: () => Response, retryable: boolean, errorName?: string) {
  return { errorName, name, response, retryable };
}
const quota = { type: "usage_limit_reached" };
export const providerFailures = [
  scenario(
    "upstream rejection despite HTTP 400",
    () => apiFailure(upstreamError),
    true,
    "AI_APICallError",
  ),
  scenario(
    "overload in a validation error",
    () => failedEvent(overloadError),
    true,
    "AI_TypeValidationError",
  ),
  scenario("unknown overload code", () => failedEvent({ ...overloadError, code: "unknown" }), true),
  scenario("ordinary invalid request", () => apiFailure(invalidError), false),
  scenario("non-transient response.failed", () => failedEvent(invalidError), false),
  scenario(
    "usage limit despite HTTP 503",
    () => apiFailure({ ...overloadError, ...quota }, 503),
    false,
  ),
  scenario(
    "usage limit despite upstream code",
    () => apiFailure({ ...upstreamError, ...quota }),
    false,
  ),
];
function apiFailure(error: Record<string, string>, status = 400) {
  return Response.json({ error }, { headers: { "content-type": "text/event-stream" }, status });
}
function failedEvent(error: Record<string, string>) {
  const response = {
    error,
    id: "resp_failed",
    model: "test",
    object: "response",
    output: [],
    status: "failed",
  };
  return eventStream([{ response, type: "response.failed" }]);
}
export function recoveringModel(response: (signal?: AbortSignal) => Response | Promise<Response>) {
  const provider = createOpenAI({
    apiKey: "test",
    fetch: Object.assign(
      async (input: Parameters<typeof fetch>[0], init?: RequestInit) =>
        response(init?.signal ?? (input instanceof Request ? input.signal : undefined)),
      { preconnect: fetch.preconnect },
    ),
  }).responses("gpt-6.1-sol");
  let attempts = 0;
  return new MockLanguageModelV4({
    doStream: async (options) => {
      if (attempts++ === 0) {
        return provider.doStream(options);
      }
      return textResponse("recovered");
    },
  });
}
