import { raceSignal } from "race-signal";
import { Agent, type Dispatcher, ProxyAgent } from "undici/index.js";

import { localize } from "../../i18n/server";
import { connectionContext } from "./connectionEvidence";
const outboundAgentOptions = { bodyTimeout: 0, headersTimeout: 0 };
export type ResolveOutboundProxy = (
  url: string,
) => string | undefined | Promise<string | undefined>;
export function createProxyDispatcher(resolveProxy: ResolveOutboundProxy) {
  const direct = new Agent(outboundAgentOptions),
    proxies = new Map<string, ProxyAgent>(),
    shutdown = new AbortController();
  async function dispatch(
    options: Dispatcher.DispatchOptions,
    handler: Dispatcher.DispatchHandler,
    signal: AbortSignal,
  ) {
    try {
      signal.throwIfAborted();
      const url = new URL(`${String(options.origin)}${options.path}`),
        proxy = await raceSignal(Promise.resolve(resolveProxy(url.href)), signal);
      signal.throwIfAborted();
      connectionContext.getStore()?.recordRoute(proxy);
      const agent = proxy
        ? proxies.getOrInsertComputed(
            proxy,
            (uri) => new ProxyAgent({ ...outboundAgentOptions, uri }),
          )
        : direct;
      agent.dispatch(options, handler);
    } catch (error_) {
      const error = error_ instanceof Error ? error_ : new Error(String(error_));
      handler.onResponseError?.(null!, error);
    }
  }
  return {
    async close() {
      shutdown.abort(new Error(localize("network:outbound.closed")));
      await Promise.all([direct.destroy(), ...proxies.values().map((agent) => agent.destroy())]);
      proxies.clear();
    },
    dispatcher: (signal?: AbortSignal | null) => {
      const active = signal ? AbortSignal.any([shutdown.signal, signal]) : shutdown.signal;
      return direct.compose(() => (options, handler) => {
        void dispatch(options, handler, active);
        return true;
      });
    },
  };
}
