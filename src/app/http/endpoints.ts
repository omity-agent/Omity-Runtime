import type { z } from "zod";

import type { Settings } from "../../domain/settings/definition";
import type { ClientIdentity } from "../access/network";
import { type AccessService, accessSessionCookie } from "../access/service";
import { errorResponse } from "./errors";
import { limitedBody, readForm, readJson, validate } from "./input/request";

export type HttpSettings = Pick<Settings, "attachments" | "server">;
interface Endpoint<Input> {
  (request: Bun.BunRequest, server: Bun.Server<unknown>): Promise<Response>;
  readonly input?: Input;
}
type Action = (
  request: Bun.BunRequest,
  client: ClientIdentity,
  body: Request | Response,
) => unknown;
type Submission<T> = (value: T, request: Bun.BunRequest, client: ClientIdentity) => unknown;

export function createEndpoints(
  access: AccessService,
  settings: HttpSettings,
  scope: "private" | "public",
) {
  const { requestBodyLimitBytes } = settings.server;

  function endpoint<Input = undefined>(action: Action, attachment = false): Endpoint<Input> {
    return async (request, server) => {
      let response: Response;
      try {
        const { headers, method } = request,
          client = access.identify(
            server.requestIP(request)?.address,
            headers.get("x-forwarded-for") ?? undefined,
          ),
          writing = method !== "GET" && method !== "HEAD" && method !== "OPTIONS";
        if (writing) {
          access.requireTrustedOrigin(
            client,
            headers.get("origin") ?? undefined,
            new URL(request.url).origin,
          );
        }
        if (scope === "private") {
          access.requireAccess(client, request.cookies.get(accessSessionCookie) ?? undefined);
        }
        const limit = requestBodyLimitBytes + (attachment ? settings.attachments.maxSizeBytes : 0),
          body = writing ? await limitedBody(request, limit, attachment) : request,
          result = await action(request, client, body);
        response = result instanceof Response ? result : Response.json(result);
        if (method === "HEAD" && response.body) {
          await response.body.cancel();
          response = new Response(null, response);
        }
      } catch (error) {
        const { body, status } = errorResponse(error);
        response = Response.json(body, { status });
      }
      response.headers.set("cache-control", "no-store");
      response.headers.set("x-content-type-options", "nosniff");
      return response;
    };
  }
  return {
    form<T>(this: void, schema: z.ZodType<T>, action: Submission<T>) {
      return endpoint<FormData>(
        async (request, client, body) =>
          action(validate(schema, await readForm(body)), request, client),
        true,
      );
    },
    json<T>(this: void, schema: z.ZodType<T>, action: Submission<T>) {
      return endpoint<T>(async (request, client, body) =>
        action(validate(schema, await readJson(body)), request, client),
      );
    },
    route: (action: Action) => endpoint(action),
  };
}
