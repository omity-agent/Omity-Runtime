import { join, resolve } from "node:path";

import { Hono } from "hono";

import { localize } from "../../i18n/server";
import { isWithin } from "../../infrastructure/configuration/configuredPath";
export function createStaticApp(root: string) {
  const app = new Hono(),
    staticRoot = resolve(root);
  app.use("*", async (c, next) => {
    await next();
    const worker = c.req.header("sec-fetch-dest") === "worker";
    c.header("vary", "Sec-Fetch-Dest");
    c.header("content-security-policy", worker ? workerPolicy : contentSecurityPolicy);
    c.header("cross-origin-opener-policy", "same-origin");
    c.header("referrer-policy", "no-referrer");
    c.header("x-content-type-options", "nosniff");
  });
  app.get("/assets/*", async (c) => {
    const file = Bun.file(resolveStaticAsset(staticRoot, c.req.path));
    return (await file.exists()) ? fileResponse(file) : c.notFound();
  });
  app.get("/", () => fileResponse(Bun.file(join(staticRoot, "index.html"))));
  return app;
}
function fileResponse(file: Bun.BunFile) {
  return new Response(file, {
    headers: {
      "content-length": file.size.toString(),
      "content-type": file.type || "application/octet-stream",
    },
  });
}
function resolveStaticAsset(root: string, requestPath: string) {
  const path = decodeURIComponent(requestPath).replace(/^\/+/u, ""),
    resolved = resolve(root, path);
  if (!isWithin(root, resolved)) {
    throw new Error(localize("http:static.pathTraversal", { path: requestPath }));
  }
  return resolved;
}
const workerPolicy = "default-src 'none'; connect-src 'self'; script-src 'self' 'wasm-unsafe-eval'",
  contentSecurityPolicy = [
    "default-src 'self'",
    "base-uri 'none'",
    "connect-src 'self'",
    "font-src 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "img-src 'self' data: blob: https: http:",
    "object-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
  ].join("; ");
