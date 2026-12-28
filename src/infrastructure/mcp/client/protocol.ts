import { Client, type Transport } from "@modelcontextprotocol/client";

import { localize } from "../../../i18n/server";
import { cleanupFailedInitialization } from "../lifecycle";
export type McpOperations = Pick<Client, "callTool" | "getProtocolEra" | "listTools">;
export async function connectProtocolClient(
  transport: Transport,
  { signal, ...callbacks }: Pick<Transport, "onclose" | "onerror"> & { signal?: AbortSignal },
) {
  const client = new Client(
    { name: "omity-agent", version: "1.0.0" },
    { versionNegotiation: { mode: "auto" } },
  );
  Object.assign(transport, callbacks);
  try {
    await client.connect(transport, { signal });
    disableClientRequestTimeout(client);
    return client;
  } catch (error) {
    return cleanupFailedInitialization(error, () => client.close());
  }
}
const setupTimeoutMethod = "_setupTimeout";
function skipRequestTimeout() {
  return;
}
function disableClientRequestTimeout(client: Client) {
  const setupTimeout: unknown = Reflect.get(client, setupTimeoutMethod);
  if (setupTimeout === skipRequestTimeout) {
    return;
  }
  if (typeof setupTimeout !== "function") {
    throw new TypeError(localize("network:mcp.requestTimeoutCloseUnsupported"));
  }
  Object.defineProperty(client, setupTimeoutMethod, {
    configurable: true,
    value: skipRequestTimeout,
    writable: true,
  });
}
