import { expect, test } from "bun:test";
import { rejects } from "node:assert/strict";

import { captureError, summarizeError } from "../../../src/failures/details";
import { installNetworking } from "../../../src/infrastructure/network/installNetworking";
import { isRetryableModelError } from "../../../src/runtime/transientErrors";
import { responsesRequest, streamError } from "../../infrastructure/network/responsesRequest";
test("a policy close retains its reason and stream progress without being retried", async () => {
  const target = Bun.serve({
    fetch: (request, server) =>
      server.upgrade(request) ? undefined : new Response(null, { status: 404 }),
    port: 0,
    websocket: {
      message(socket) {
        socket.send(JSON.stringify({ type: "response.created" }));
        socket.close(1008, "denied");
      },
    },
  });
  await using networking = new AsyncDisposableStack();
  networking.defer(() => target.stop(true));
  networking.defer(installNetworking(() => undefined));
  const response = await responsesRequest(new URL("/responses", target.url)),
    failure = await streamError(response);
  expect(failure).toBeInstanceOf(Error);
  expect(isRetryableModelError(failure)).toBe(false);
  const error = captureError(failure),
    summary = summarizeError(error);
  expect(error.details).toMatchObject({
    close: { code: 1008, reason: "denied", wasClean: true },
    isRetryable: false,
    stream: { lastEventType: "response.created", messagesReceived: 1 },
  });
  expect(summary).not.toHaveProperty("message");
});
test("Responses request cancellation closes the active WebSocket", async () => {
  const controller = new AbortController(),
    closed = Promise.withResolvers<void>(),
    target = Bun.serve({
      fetch(request, server) {
        return server.upgrade(request) ? undefined : new Response(null, { status: 404 });
      },
      port: 0,
      websocket: {
        close: () => closed.resolve(),
        message: () => controller.abort(new Error("request cancelled")),
      },
    });
  await using networking = new AsyncDisposableStack();
  networking.defer(() => target.stop(true));
  networking.defer(installNetworking(() => undefined));
  const response = await responsesRequest(new URL("/responses", target.url), {
    signal: controller.signal,
  });
  await rejects(response.text(), { message: /request cancelled/u });
  await closed.promise;
});
test("an already cancelled Responses request never starts a WebSocket handshake", async () => {
  let connections = 0;

  await using networking = new AsyncDisposableStack();
  networking.defer(
    installNetworking(() => {
      connections += 1;
      return;
    }),
  );
  await rejects(
    responsesRequest("http://cancelled.invalid/responses", {
      signal: AbortSignal.abort(new Error("cancelled before connect")),
    }),
    { message: /cancelled before connect/u },
  );
  expect(connections).toBe(0);
});
