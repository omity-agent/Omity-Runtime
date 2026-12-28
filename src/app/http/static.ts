import { join, resolve } from "node:path";

import { isWithin } from "../../infrastructure/configuration/configuredPath";

export function staticHandler(root: string) {
  const assets = resolve(root, "assets"),
    index = join(root, "index.html");
  return async (request: Request) => {
    const worker = request.headers.get("sec-fetch-dest") === "worker",
      headers = new Headers({
        "content-security-policy": worker ? workerPolicy : contentSecurityPolicy,
        "cross-origin-opener-policy": "same-origin",
        "referrer-policy": "no-referrer",
        vary: "Sec-Fetch-Dest",
        "x-content-type-options": "nosniff",
      }),
      { pathname } = new URL(request.url);
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response(null, { headers, status: 404 });
    }
    let path: string | undefined;
    if (pathname === "/") {
      path = index;
    } else if (pathname.startsWith("/assets/")) {
      try {
        const file = resolve(assets, decodeURIComponent(pathname.slice("/assets/".length)));
        if (isWithin(assets, file) && !file.includes("\0")) {
          path = file;
        }
      } catch (error) {
        if (!(error instanceof URIError)) {
          throw error;
        }
        return new Response(null, { headers, status: 400 });
      }
    }
    const file = path && Bun.file(path);
    if (!file || !(await file.exists())) {
      return new Response(null, { headers, status: 404 });
    }
    headers.set("content-length", file.size.toString());
    headers.set("content-type", file.type || "application/octet-stream");
    return new Response(request.method === "HEAD" ? null : file, { headers });
  };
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
