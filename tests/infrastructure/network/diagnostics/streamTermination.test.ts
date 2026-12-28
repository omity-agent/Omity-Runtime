import { expect, test } from "bun:test";

import { isPlainObject } from "es-toolkit";

import { captureError, summarizeError } from "../../../../src/failures/details";
import { installNetworking } from "../../../../src/infrastructure/network/installNetworking";
import { isRetryableModelError } from "../../../../src/runtime/transientErrors";
import { anyValue } from "../../../support/asymmetric";
import { startRecordingProxy } from "../localProxyFixture";
import { diagnosticRequest, streamError } from "../responsesRequest";
import { type FramedOriginMode, startFramedOrigin } from "./framedOrigin";
async function streamFailure(mode: FramedOriginMode, proxied = false) {
  const origin = await startFramedOrigin(mode),
    proxy = proxied ? await startRecordingProxy(origin.port) : undefined,
    proxyUrl = proxy?.url.replace("://", "://private-user:private-password@");
  try {
    await using networking = new AsyncDisposableStack();
    networking.defer(installNetworking(() => proxyUrl));
    const response = await diagnosticRequest(origin.url, "private-prompt"),
      failure =
        mode === "hold" ? await localShutdown(response, networking) : await streamError(response);
    return {
      error: captureError(failure),
      proxyOrigin: proxy ? new URL(proxy.url).origin : undefined,
      retryable: isRetryableModelError(failure),
    };
  } finally {
    await proxy?.close();
    await origin.close();
  }
}
async function localShutdown(response: Response, networking: AsyncDisposableStack) {
  const reader = response.body!.getReader();
  await reader.read();
  await networking.disposeAsync();
  try {
    for (;;) {
      if ((await reader.read()).done) {
        break;
      }
    }
  } catch (error) {
    if (error instanceof Error) {
      return error;
    }
    throw error;
  }
  throw new Error("Expected stream failure");
}
test("an unframed remote EOF preserves stream timing and socket closure evidence", async () => {
  const { error, retryable } = await streamFailure("end");
  expect(retryable).toBe(true);
  const timing: unknown = error.details?.["timing"];
  if (!isPlainObject(timing)) {
    throw new Error("诊断测试没有响应时序");
  }
  expect(timing["lastMessageAgeMs"]).toBeGreaterThanOrEqual(30);
  expect(error.details).toMatchObject({
    close: { code: 1006, wasClean: false },
    phase: "stream",
    runtime: { bun: Bun.version, undici: anyValue(String) },
    stream: {
      bytesReceived: anyValue(Number),
      lastEventType: "response.custom_tool_call_input.delta",
      lastItemId: "diagnostic-item",
      lastOutputIndex: 1,
      lastSequenceNumber: 7,
      messagesReceived: 2,
      responseId: "diagnostic-response",
    },
    timing: {
      durationMs: anyValue(Number),
      failedAt: anyValue(String),
      firstMessageAfterMs: anyValue(Number),
      handshakeDurationMs: anyValue(Number),
      lastMessageAgeMs: anyValue(Number),
      requestSentAfterMs: anyValue(Number),
      startedAt: anyValue(String),
    },
    transport: {
      bytesRead: anyValue(Number),
      bytesWritten: anyValue(Number),
      closeHadError: false,
      endReceived: true,
      peer: { remoteAddress: "127.0.0.1", remotePort: anyValue(Number) },
    },
  });
  expect(error.details?.["transport"]).not.toHaveProperty("route");
  expect(JSON.stringify(error.details).match(/"route":/gu)).toHaveLength(1);
  expect(JSON.stringify(summarizeError(error))).not.toContain("private-");
});
test("a reset after response data preserves the native transport error", async () => {
  const { error, retryable } = await streamFailure("reset");
  expect(retryable).toBe(true);
  expect(error.cause?.details).toMatchObject({ code: "ECONNRESET" });
  expect(error.details).toMatchObject({
    close: { code: 1006, wasClean: false },
    stream: { messagesReceived: 2 },
    transport: { closeHadError: true, endReceived: false },
  });
  const summary = summarizeError(error);
  expect(summary).not.toHaveProperty("causes");
  expect(JSON.stringify(summary).match(/"code":"ECONNRESET"/gu)).toHaveLength(1);
});
test("a server close frame retains its explicit reason and correlation identifiers", async () => {
  const { error } = await streamFailure("close");
  expect(error.details).toMatchObject({
    attempts: [{ headers: { "x-request-id": "diagnostic-request" } }],
    close: { code: 1011, reason: "upstream unavailable" },
    stream: { responseId: "diagnostic-response" },
  });
  expect(JSON.stringify(summarizeError(error))).not.toContain("private-");
});
test("a proxied stream failure records the route without leaking credentials or payloads", async () => {
  const { error, proxyOrigin } = await streamFailure("end", true);
  expect(error.details).toMatchObject({
    attempts: [{ route: { origin: proxyOrigin, type: "proxy" } }],
  });
  expect(JSON.stringify(summarizeError(error))).not.toContain("private-");
});
test("a locally closed network runtime is distinguished from an unsolicited disconnect", async () => {
  const { error } = await streamFailure("hold");
  expect(error.details).toMatchObject({
    close: { code: 1006 },
    phase: "stream",
    transport: { closeRequestedBy: "network-runtime" },
  });
});
