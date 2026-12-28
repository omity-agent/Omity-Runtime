import { expect, test } from "bun:test";

import { anyValue } from "../../support/asymmetric";
import { liveApplication } from "./liveApplication";
test("real HTTP access rejects public reads and cross-site writes while registration tickets are single-use", async () => {
  const origin = "https://omity.example.test";
  await using app = liveApplication({
    access: {
      loginRateLimit: { attempts: 4, windowMs: 5000 },
      publicOrigin: origin,
      trustedProxies: ["127.0.0.1/32"],
    },
  });
  const remote = { "x-forwarded-for": "203.0.113.9" },
    unauthorized = await fetch(`${app.url}/api/sessions`, { headers: remote });
  expect(unauthorized.status).toBe(401);
  expect(unauthorized.headers.get("cache-control")).toBe("no-store");
  expect(unauthorized.headers.get("x-content-type-options")).toBe("nosniff");
  expect(await unauthorized.json()).toMatchObject({ error: { code: "AUTH_REQUIRED" } });
  for (const [chain, status] of [
    ["10.0.0.3, 203.0.113.9, ::ffff:127.0.0.1", 401],
    ["127.0.0.1, 127.0.0.1", 400],
    ["invalid, 203.0.113.9", 400],
  ] as const) {
    const response = await fetch(`${app.url}/api/sessions`, {
      headers: { "x-forwarded-for": chain },
    });
    expect(response.status).toBe(status);
  }
  const crossSite = await fetch(`${app.url}/api/sessions/unknown/control`, {
    body: JSON.stringify({ control: "cancel" }),
    headers: { origin: "https://untrusted.invalid" },
    method: "POST",
  });
  expect(crossSite.status).toBe(403);
  const ticket = await fetch(`${app.url}/api/access/register/ticket`, { method: "POST" }),
    body: unknown = await ticket.json();
  expect(ticket.status).toBe(200);
  const request = () =>
      fetch(`${app.url}/api/access/register/options`, {
        body: JSON.stringify(body),
        headers: { ...remote, "content-type": "application/json", origin },
        method: "POST",
      }),
    options = await request();
  expect(options.status).toBe(200);
  for (const attribute of ["HttpOnly", "Secure", "Path=/", "SameSite=Strict"]) {
    expect(options.headers.get("set-cookie")).toContain(attribute);
  }
  expect(await options.json()).toMatchObject({ options: { challenge: anyValue(String) } });
  const replay = await request();
  expect(replay.status).toBe(403);
  expect(app.requests).toEqual([]);
});
