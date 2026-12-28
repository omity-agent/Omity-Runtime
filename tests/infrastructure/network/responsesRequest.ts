import { ok } from "node:assert/strict";

import { restrictedModelFetch } from "../../../src/infrastructure/model/restrictedFetch";
import { installNetworking } from "../../../src/infrastructure/network/installNetworking";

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

export function socketEndpoint(
  resources: AsyncDisposableStack,
  websocket: Bun.WebSocketHandler<undefined>,
) {
  const target = Bun.serve({
    fetch: (request, server) =>
      server.upgrade(request) ? undefined : new Response(null, { status: 404 }),
    hostname: "127.0.0.1",
    port: 0,
    websocket,
  });
  resources.defer(() => target.stop(true));
  resources.defer(installNetworking(() => undefined));
  return new URL("/responses", target.url);
}
