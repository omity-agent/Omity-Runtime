import {
  authenticationBody,
  registrationBody,
  registrationOptionsBody,
} from "../../contracts/authentication";
import { localize } from "../../i18n/server";
import { accessChallengeCookie, type AccessService, accessSessionCookie } from "../access/service";
import { createEndpoints, type HttpSettings } from "./endpoints";
import { HttpError } from "./errors";

export function accessRoutes(access: AccessService, settings: HttpSettings) {
  const { json, route } = createEndpoints(access, settings, "public"),
    { route: authenticated } = createEndpoints(access, settings, "private");

  function startChallenge(cookies: Bun.CookieMap, id: string) {
    setCookie(cookies, accessChallengeCookie, id, access.challengeTtlMs);
  }
  function startSession(cookies: Bun.CookieMap, token: string) {
    setCookie(cookies, accessSessionCookie, token, access.sessionTtlMs);
    setCookie(cookies, accessChallengeCookie, "", 0);
  }
  return {
    "/api/access": {
      GET: route(({ cookies }, client) =>
        access.status(client, cookies.get(accessSessionCookie) ?? undefined),
      ),
    },
    "/api/access/login": {
      POST: json(authenticationBody, async (body, { cookies }, client) => {
        const token = await access.authenticate(client, challengeCookie(cookies), body);
        startSession(cookies, token);
        return { authenticated: true };
      }),
    },
    "/api/access/login/options": {
      POST: route(async ({ cookies }, client) => {
        const { challengeId, options } = await access.authenticationOptions(client);
        startChallenge(cookies, challengeId);
        return { options };
      }),
    },
    "/api/access/logout": {
      POST: authenticated(({ cookies }) => {
        access.logout(cookies.get(accessSessionCookie) ?? undefined);
        setCookie(cookies, accessSessionCookie, "", 0);
        return { authenticated: false };
      }),
    },
    "/api/access/register": {
      POST: json(registrationBody, async (body, { cookies }) => {
        const { token, credentialCount, verified } = await access.register(
          challengeCookie(cookies),
          body,
        );
        startSession(cookies, token);
        return { credentialCount, verified };
      }),
    },
    "/api/access/register/options": {
      POST: json(registrationOptionsBody, async ({ ticket }, { cookies }, client) => {
        const { challengeId, options, origin } = await access.registrationOptions(client, ticket);
        startChallenge(cookies, challengeId);
        return { options, origin };
      }),
    },
    "/api/access/register/ticket": {
      POST: route((_, client) => access.registrationTicket(client)),
    },
  };
}

function challengeCookie(cookies: Bun.CookieMap) {
  const challenge = cookies.get(accessChallengeCookie);
  if (!challenge) {
    throw new HttpError(400, localize("http:access.challengeCookieMissing"));
  }
  return challenge;
}

function setCookie(cookies: Bun.CookieMap, name: string, value: string, ttlMs: number) {
  cookies.set(name, value, {
    httpOnly: true,
    maxAge: Math.floor(ttlMs / 1000),
    path: "/",
    sameSite: "strict",
    secure: true,
  });
}
