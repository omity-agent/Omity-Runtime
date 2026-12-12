import { expect, test } from "bun:test";
import { once } from "node:events";
import { createServer } from "node:http";
import type { Socket } from "node:net";
import { promisify } from "node:util";

import { captureError } from "../../../src/failures/details";
import { installNetworking } from "../../../src/infrastructure/network/installNetworking";
import { responsesRequest, streamError } from "./responsesRequest";
test("wss:// retains the HTTP proxy's default CONNECT route", async () => {
  const requests: { method: string | undefined; target: string | undefined }[] = [],
    sockets = new Set<Socket>(),
    proxy = createServer((request, response) => {
      requests.push({ method: request.method, target: request.url });
      response.writeHead(403);
      response.end();
    });
  proxy.on("connection", (socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
  });
  proxy.on("connect", (request, socket) => {
    requests.push({ method: request.method, target: request.url });
    socket.end("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
  });
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  const address = proxy.address();
  if (!address || typeof address === "string") {
    throw new Error("测试代理未监听 TCP 端口");
  }

  try {
    await using networking = new AsyncDisposableStack();
    networking.defer(installNetworking(() => `http://127.0.0.1:${address.port.toString()}`));
    const response = await responsesRequest("https://secure-socket.invalid/responses", {
        signal: AbortSignal.timeout(2000),
      }),
      failure = await streamError(response);
    expect(failure).toBeInstanceOf(Error);
    expect(failure.message).toBe("Responses WebSocket 连接失败");
    const attempts = captureError(failure).details?.["attempts"];
    expect(attempts).toEqual([
      expect.objectContaining({
        route: { origin: `http://127.0.0.1:${address.port.toString()}`, type: "proxy" },
      }),
    ]);
    expect(attempts).not.toContainEqual(expect.objectContaining({ status: 403 }));
    expect(requests).toEqual([{ method: "CONNECT", target: "secure-socket.invalid:443" }]);
  } finally {
    const closed = promisify(proxy.close.bind(proxy))();
    for (const socket of sockets) {
      socket.destroy();
    }
    await closed;
  }
});
