import { ok } from "node:assert/strict";

import { restrictedModelFetch } from "../../../src/agent/model/restrictedFetch";

interface RequestOptions {
  apiKey?: string;
  headers?: HeadersInit;
  input?: string;
  signal?: AbortSignal;
  stream?: boolean;
}
export function responsesRequest(
  url: string | URL,
  { apiKey = "test-key", headers, input, signal, stream }: RequestOptions = {},
) {
  const fetchResponse = restrictedModelFetch("responses", {}, { apiKey });
  return fetchResponse(url, {
    body: JSON.stringify({ input: input ?? [], model: "test-model", stream }),
    headers,
    method: "POST",
    signal,
  });
}
export function diagnosticRequest(url: string, input?: string) {
  return responsesRequest(url, {
    apiKey: "private-api-key",
    headers: { cookie: "private-request-cookie=secret" },
    input,
    signal: AbortSignal.timeout(3000),
  });
}
export async function streamError(response: Response) {
  const failure: unknown = await response.text().catch((error: unknown) => error);
  ok(failure instanceof Error, "Expected a failed Responses stream");
  return failure;
}
