import { expect, test } from "bun:test";

import { captureError, summarizeError } from "../../../../src/failures/details";
import { installNetworking } from "../../../../src/infrastructure/network/installNetworking";
import {
  createSocketTransport,
  registerSocketTransport,
} from "../../../../src/infrastructure/network/socketTransport";
import { isRetryableModelError } from "../../../../src/runtime/transientErrors";
import { anyValue } from "../../../support/asymmetric";
import { diagnosticRequest, streamError } from "../responsesRequest";
import { type RetryOriginMode, startRetryOrigin } from "./retryOrigin";
async function runRetriedRequest(mode: RetryOriginMode) {
  const origin = await startRetryOrigin(mode),
    transport = createSocketTransport(() => origin.dispatcher);
  await using networking = new AsyncDisposableStack();
  networking.defer(() => origin.close());
  networking.defer(installNetworking(() => undefined));
  networking.defer(() => transport.close());
  registerSocketTransport(globalThis.fetch, transport.connect);
  const response = await diagnosticRequest(`${origin.url}/responses?secret=private-query`);
  if (mode === "complete") {
    const text = await response.text();
    expect(origin.protocols).toEqual(["h2", "http/1.1"]);
    expect(text).toContain("event: response.completed");
    return undefined;
  }
  const failure = await streamError(response);
  expect(origin.protocols).toEqual(["h2", "http/1.1"]);
  expect(isRetryableModelError(failure)).toBe(mode === "reset" || mode === "disconnect");
  const error = captureError(failure);
  if (mode !== "reset") {
    expect(error.cause?.details?.["code"]).not.toBe("UND_ERR_INFO");
  }
  return error;
}
async function handshakeFailure(
  mode: "invalid" | "rejected" | "reset",
  last: Record<string, unknown>,
) {
  const error = (await runRetriedRequest(mode))!,
    timing = { durationMs: anyValue(Number), startedAfterMs: anyValue(Number) };
  expect(error.details).toMatchObject({
    attempts: [
      { ...timing, error: { details: { code: "UND_ERR_INFO" } } },
      { ...timing, ...last },
    ],
    phase: "handshake",
  });
  expect(JSON.stringify(error.details?.["attempts"])).not.toContain('"startedAt":');
  if (mode !== "reset") {
    expect(error.message).toBe("Responses WebSocket 连接失败");
  }
  return error;
}
test.each(["invalid", "rejected"] as const)(
  "HTTP/1.1 %s retry reports the final handshake and retains HTTP/2 diagnostics",
  async (mode) => {
    const status = mode === "invalid" ? 101 : 403,
      headers = {
        "x-request-id": `final-${mode}`,
        ...(status === 101
          ? { "cf-ray": "test-ray", "sec-websocket-accept": "invalid-accept" }
          : {}),
      },
      error = await handshakeFailure(mode, { headers, protocol: "HTTP/1.1", status });
    expect(error.details).not.toHaveProperty("status");
    expect(error.details).not.toHaveProperty("requestId");
    const summary = summarizeError(error),
      serialized = JSON.stringify(summary);
    expect(summary).not.toHaveProperty("message");
    expect(serialized).not.toContain('"message":""');
    expect(serialized.split(`"status":${status.toString()}`)).toHaveLength(2);
    expect(serialized).not.toContain("private-");
  },
);
test("a transport failure during the retry retains the final native error", async () => {
  const code = "UND_ERR_SOCKET",
    error = await handshakeFailure("reset", { error: { details: { code } } });
  expect(error.cause?.details?.["code"]).toBe(code);
  const summary = summarizeError(error);
  expect(summary).not.toHaveProperty("causes");
  expect(JSON.stringify(summary).match(/"code":"UND_ERR_INFO"/gu)).toHaveLength(1);
  expect(JSON.stringify(summary).match(/"code":"UND_ERR_SOCKET"/gu)).toHaveLength(1);
});
test("an established WebSocket failure is identified as a stream failure", async () => {
  const error = (await runRetriedRequest("disconnect"))!;
  expect(error.message).toBe("Responses WebSocket 在响应完成前关闭");
  expect(error.details).toMatchObject({
    close: { code: 1006, wasClean: false },
    isRetryable: true,
    phase: "stream",
    stream: { messagesReceived: 0 },
    timing: {
      durationMs: anyValue(Number),
      handshakeDurationMs: anyValue(Number),
      requestSentAfterMs: anyValue(Number),
    },
    transport: {
      tls: { alpnProtocol: "http/1.1", protocol: anyValue(String) },
    },
  });
  expect(error.details?.["close"]).not.toHaveProperty("reason");
  expect(error.details).not.toHaveProperty("reasonUnavailable");
  expect(error.details).not.toHaveProperty("status");
  const summary = summarizeError(error);
  expect(summary).not.toHaveProperty("message");
  expect(summary).not.toHaveProperty("causes");
  expect(isRetryableModelError(error)).toBe(true);
});
test("HTTP/2 negotiation failure does not prevent a successful HTTP/1.1 response", async () => {
  await runRetriedRequest("complete");
});
