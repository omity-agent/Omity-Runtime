import { eventStream } from "./modelEndpoint";
function failed(code: string, message: string) {
  return { response: { error: { code, message } }, type: "response.failed" };
}
const upstream = { ...failed("upstream_error", "Upstream request failed"), sequence_number: 0 },
  invalid = { ...failed("invalid_request", "Invalid request"), sequence_number: 0 },
  quota = {
    error: { message: "The usage limit has been reached", type: "usage_limit_reached" },
    sequence_number: 0,
    type: "error",
  };
function failure(
  name: string,
  event: Record<string, unknown>,
  retryable: boolean,
  details?: Record<string, unknown>,
  message?: string,
) {
  const response = { created_at: 1, id: "response-failed", model: "gpt-6.1-sol" },
    item = { id: "message-failed", type: "message" },
    partial = {
      delta: "partial response",
      item_id: item.id,
      output_index: 0,
      type: "response.output_text.delta",
    };
  return {
    errorName: details ? "AI_StreamProviderError" : undefined,
    expectedError: details ? { details, ...(message ? { message } : {}) } : undefined,
    name,
    response: () =>
      eventStream([
        { response, type: "response.created" },
        { item, output_index: 0, type: "response.output_item.added" },
        partial,
        event,
      ]),
    retryable,
  };
}
const retryDetails = { isRetryable: true, statusCode: 500 };
export const generationFailures = [
  failure(
    "upstream failure after partial output",
    upstream,
    true,
    { ...retryDetails, code: "upstream_error", data: upstream, type: "response.failed" },
    upstream.response.error.message,
  ),
  failure(
    "stream break without a sequence number after partial output",
    failed("upstream_stream_break", "The upstream connection closed early"),
    true,
  ),
  failure("invalid request after partial output", invalid, false, {
    code: "invalid_request",
    isRetryable: false,
    statusCode: 400,
  }),
  failure(
    "usage limit overriding the SDK retryable flag after partial output",
    quota,
    false,
    { ...retryDetails, data: quota, type: "usage_limit_reached" },
    quota.error.message,
  ),
];
