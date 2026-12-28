import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
} from "@simplewebauthn/browser";

import {
  accessStatusSchema,
  authenticatedSchema,
  loginOptionsSchema,
  registeredSchema,
  registrationOptionsSchema,
  ticketSchema,
} from "../../../contracts/authentication";
import { localize } from "../i18n";
import { request } from "./httpTransport";
export type { AccessStatus } from "../../../contracts/authentication";
export async function accessStatus() {
  return request("/api/access", accessStatusSchema, { method: "GET" });
}
export async function login() {
  requireWebAuthn();
  const { options } = await request("/api/access/login/options", loginOptionsSchema, {
      method: "POST",
    }),
    response = await startAuthentication({ optionsJSON: options });
  return request("/api/access/login", authenticatedSchema, { body: response, method: "POST" });
}
export async function register(ticket?: string) {
  requireWebAuthn();
  const { options, origin } = await request(
    "/api/access/register/options",
    registrationOptionsSchema,
    { body: ticket ? { ticket } : {}, method: "POST" },
  );
  if (origin !== globalThis.location.origin) {
    throw new Error(localize("credentials:setupOriginRequired", { origin }));
  }
  const response = await startRegistration({ optionsJSON: options });
  return request("/api/access/register", registeredSchema, { body: response, method: "POST" });
}
export async function registrationTicket() {
  return request("/api/access/register/ticket", ticketSchema, { method: "POST" });
}
export async function logout() {
  return request("/api/access/logout", authenticatedSchema, { method: "POST" });
}
function requireWebAuthn() {
  if (!browserSupportsWebAuthn()) {
    throw new Error(localize("credentials:webAuthnUnsupported"));
  }
}
