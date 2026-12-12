import { subscribe, unsubscribe } from "node:diagnostics_channel";
import { Socket } from "node:net";

import { isObject } from "es-toolkit/compat";
import type { Dispatcher } from "undici/index.js";

import { connectionContext, ConnectionEvidence } from "./connectionEvidence";
const peers = new WeakMap<object, ConnectionEvidence>();
function requestCreated(message: unknown) {
  const evidence = connectionContext.getStore();
  if (evidence && isObject(message) && "request" in message && isObject(message.request)) {
    const { request } = message;
    if ("upgrade" in request && request.upgrade === "websocket") {
      peers.set(request, evidence);
    }
  }
}
function sendingHeaders(message: unknown) {
  if (
    isObject(message) &&
    "request" in message &&
    isObject(message.request) &&
    "socket" in message &&
    message.socket instanceof Socket
  ) {
    peers.get(message.request)?.capturePeer(message.socket);
  }
}
let consumers = 0;
export function registerHandshakeChannels() {
  if (consumers++ === 0) {
    subscribe("undici:request:create", requestCreated);
    subscribe("undici:client:sendHeaders", sendingHeaders);
  }
  return () => {
    if (--consumers === 0) {
      unsubscribe("undici:request:create", requestCreated);
      unsubscribe("undici:client:sendHeaders", sendingHeaders);
    }
  };
}
export class SocketHandshake {
  readonly attempts: ConnectionEvidence[] = [];
  get current() {
    return this.attempts.at(-1);
  }
  observe(dispatcher: Dispatcher) {
    return dispatcher.compose((dispatch) => (options, handler) => {
      const evidence = new ConnectionEvidence(),
        upgrade = handler.onRequestUpgrade?.bind(handler),
        start = handler.onResponseStart?.bind(handler),
        fail = handler.onResponseError?.bind(handler);
      this.attempts.push(evidence);
      handler.onRequestUpgrade = (controller, status, headers, socket) => {
        evidence.captureResponse(controller, status, headers);
        evidence.attach(socket);
        return upgrade?.(controller, status, headers, socket);
      };
      handler.onResponseStart = (controller, status, headers, statusText) => {
        evidence.captureResponse(controller, status, headers);
        start?.(controller, status, headers, statusText);
      };
      handler.onResponseError = (controller, error) => {
        evidence.fail(error);
        fail?.(controller, error);
      };
      return connectionContext.run(evidence, dispatch, options, handler);
    });
  }
}
