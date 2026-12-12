import { isPlainObject, omit } from "es-toolkit";
import { encode } from "eventsource-encoder";
import { raceSignal } from "race-signal";

import { localize } from "../../i18n/server";
import { openOutboundSocket } from "../../infrastructure/network/socketTransport";
import { StreamEvidence } from "./streamEvidence";
import { type FailureEvent, responseEventError, ResponsesWebsocketError } from "./websocketFailure";
interface WebsocketCredentials {
  apiKey: string;
  headers?: Record<string, string>;
  onHandshake?: (headers: Headers) => void;
  stream?: boolean;
}
export type ResponsesWebsocketSettings =
  | WebsocketCredentials
  | ((request: Request) => WebsocketCredentials | Promise<WebsocketCredentials>);
const terminalEvents = new Set(["response.completed", "response.failed", "response.incomplete"]);
export async function sendResponsesWebsocket(
  request: Request,
  body: Record<string, unknown>,
  settings: ResponsesWebsocketSettings,
) {
  const { signal } = request,
    url = new URL(request.url);
  signal.throwIfAborted();
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new TypeError(localize("agent:model.websocketUrlInvalid"));
  }
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  const credentials =
      typeof settings === "function"
        ? await raceSignal(Promise.resolve(settings(request)), signal)
        : settings,
    headers = new Headers(request.headers);
  signal.throwIfAborted();
  for (const name of ["content-length", "content-type", "host"]) {
    headers.delete(name);
  }
  for (const [name, value] of Object.entries(credentials.headers ?? {})) {
    headers.set(name, value);
  }
  headers.set("authorization", `Bearer ${credentials.apiKey}`);
  const frame = JSON.stringify({
      ...omit(body, ["background", "stream"]),
      stream: credentials.stream,
      type: "response.create",
    }),
    progress = new StreamEvidence(),
    { socket, handshake } = openOutboundSocket(url, headers),
    listeners = new AbortController(),
    options = { signal: listeners.signal },
    recordHeaders = () => {
      if (handshake.current?.headers) {
        credentials.onHandshake?.(handshake.current.headers);
      }
    },
    cleanup = () => {
      listeners.abort();
      socket.close();
    },
    stream = new ReadableStream<Uint8Array>({
      cancel: cleanup,
      start(controller) {
        let failure: FailureEvent = {};
        const fail = (error: unknown) => {
          cleanup();
          controller.error(error);
        };
        socket.addEventListener(
          "open",
          () => {
            progress.opened();
            try {
              recordHeaders();
              socket.send(frame);
              progress.sent();
            } catch (error) {
              fail(error);
            }
          },
          options,
        );
        socket.addEventListener(
          "error",
          (event) => {
            failure = { error: event.error, message: event.message };
            if (!progress.connected) {
              try {
                recordHeaders();
              } catch (error) {
                fail(error);
              }
            }
          },
          options,
        );
        socket.addEventListener(
          "close",
          ({ code, reason, wasClean }) => {
            failure.close = { code, reason, wasClean };
            fail(new ResponsesWebsocketError(url, handshake, failure, progress));
          },
          options,
        );
        socket.addEventListener(
          "message",
          ({ data: payload }) => {
            progress.received(payload);
            try {
              const { message, event, data } = parseEvent(payload);
              progress.event(message);
              if (event === "error") {
                throw responseEventError(request.url, body, message);
              }
              controller.enqueue(Buffer.from(encode({ data, event })));
              if (terminalEvents.has(event)) {
                cleanup();
                controller.close();
              }
            } catch (error) {
              fail(error);
            }
          },
          options,
        );
        signal.addEventListener("abort", () => fail(signal.reason), options);
      },
    });
  return new Response(stream, {
    headers: { "cache-control": "no-cache", "content-type": "text/event-stream" },
  });
}
function parseEvent(data: unknown) {
  if (typeof data !== "string") {
    throw new TypeError(localize("agent:model.websocketTextFrameRequired"));
  }
  const message: unknown = JSON.parse(data);
  if (!isPlainObject(message) || typeof message["type"] !== "string") {
    throw new TypeError(localize("agent:model.websocketEventTypeMissing"));
  }
  return { data, event: message["type"], message };
}
