import { once } from "node:events";
import { createServer, type IncomingMessage } from "node:http";
import { connect, type Server } from "node:net";
import type { Duplex } from "node:stream";
import { promisify } from "node:util";

import { Agent, request as requestDirect, upgrade as upgradeDirect } from "undici/index.js";
export async function startRecordingProxy(targetPort: number) {
  const requests: { authority: string; authorization?: string }[] = [],
    methods: string[] = [],
    failures: Error[] = [],
    sockets = new Set<Duplex>(),
    direct = new Agent(),
    server = createServer((request, response) => {
      void (async () => {
        try {
          const { target, headers } = destination(request),
            upstream = await requestDirect(target, {
              body: request,
              dispatcher: direct,
              headers,
              method: request.method,
            });
          response.writeHead(upstream.statusCode, upstream.headers);
          upstream.body.pipe(response);
        } catch (error) {
          response.destroy(error instanceof Error ? error : new Error(String(error)));
        }
      })();
    });
  function destination(request: IncomingMessage) {
    const url = new URL(request.url ?? ""),
      headers = { ...request.headers };
    methods.push(request.method ?? "GET");
    requests.push({
      authority: `${url.hostname}:${url.port || "80"}`,
      authorization: headers["proxy-authorization"],
    });
    delete headers["proxy-authorization"];
    return {
      headers,
      target: `http://127.0.0.1:${targetPort.toString()}${url.pathname}${url.search}`,
    };
  }
  server.on("connect", (request, downstream, head) => {
    methods.push("CONNECT");
    requests.push({
      authority: request.url ?? "",
      authorization: request.headers["proxy-authorization"],
    });
    const upstream = connect(targetPort, "127.0.0.1", () => {
      downstream.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      upstream.write(head);
      downstream.pipe(upstream).pipe(downstream);
    });
    trackTunnel(sockets, upstream, downstream);
  });
  server.on("upgrade", (request, downstream, head) => {
    const { target, headers } = destination(request);
    void forwardUpgrade({ dispatcher: direct, downstream, head, headers, sockets, target }).catch(
      (error: unknown) => {
        failures.push(error instanceof Error ? error : new Error(String(error)));
        downstream.destroy();
      },
    );
  });
  const { port, close } = await listenLocal(server, sockets, failures);
  return {
    async close() {
      await direct.destroy();
      await close();
    },
    methods,
    requests,
    url: `http://127.0.0.1:${port.toString()}`,
  };
}

function trackTunnel(sockets: Set<Duplex>, upstream: Duplex, downstream: Duplex) {
  sockets.add(upstream);
  upstream.once("close", () => sockets.delete(upstream));
  upstream.on("error", (error) => downstream.destroy(error));
  downstream.on("error", () => upstream.destroy());
  downstream.once("close", () => upstream.destroy());
}
export async function forwardUpgrade({
  target,
  headers,
  dispatcher,
  sockets,
  downstream,
  head,
}: {
  target: string | URL;
  headers: IncomingMessage["headers"];
  dispatcher: Agent;
  sockets: Set<Duplex>;
  downstream: Duplex;
  head: Buffer;
}) {
  delete headers.connection;
  delete headers.upgrade;
  const upstream = await upgradeDirect(target, { dispatcher, headers, protocol: "websocket" }),
    responseHeaders = Object.entries(upstream.headers).flatMap(([name, value]) =>
      [value ?? []].flat().map((entry) => `${name}: ${entry}`),
    );
  downstream.write(["HTTP/1.1 101 Switching Protocols", ...responseHeaders, "", ""].join("\r\n"));
  upstream.socket.write(head);
  downstream.pipe(upstream.socket).pipe(downstream);
  trackTunnel(sockets, upstream.socket, downstream);
}
export async function listenLocal(
  server: Server,
  sockets = new Set<Duplex>(),
  failures: unknown[] = [],
) {
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("No TCP port");
  }
  return {
    close: async () => {
      const closed = promisify(server.close.bind(server))();
      for (const socket of sockets) {
        socket.destroy();
      }
      await closed;
      if (failures.length > 0) {
        throw new AggregateError(failures, "Local test server failed");
      }
    },
    port: address.port,
  };
}
