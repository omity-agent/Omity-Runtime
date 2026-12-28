import { type McpLoadDetails, mcpLoadDetailsSchema } from "../../../failures/mcpDiagnostics";
import type { ApiRoutes } from "../../http/handler";
import { localize } from "../i18n";
import { z } from "./validation";
type ApiPath = keyof ApiRoutes;
type Payload<Handler> = Handler extends { readonly input?: infer Input }
  ? [Input] extends [undefined]
    ? { body?: never }
    : { body: Input }
  : never;
type RequestOptions<Path extends ApiPath> = {
  [Method in keyof ApiRoutes[Path]]: { method: Method & string } & Payload<ApiRoutes[Path][Method]>;
}[keyof ApiRoutes[Path]] &
  (Path extends `${string}:sessionId${string}` ? { sessionId: string } : { sessionId?: never }) & {
    signal?: AbortSignal;
    headers?: HeadersInit;
    query?: URLSearchParams;
  };

export function apiPath(path: ApiPath, sessionId?: string) {
  return `.${sessionId === undefined ? path : path.replace(":sessionId", encodeURIComponent(sessionId))}`;
}
const errorResponse = z.object({
  error: z.object({
    code: z.string(),
    details: mcpLoadDetailsSchema.optional(),
    message: z.string(),
  }),
});
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly path: string,
    readonly details?: McpLoadDetails,
  ) {
    super(message);
    this.name = "ApiError";
  }
}
export async function request<Path extends ApiPath, T>(
  path: Path,
  schema: z.ZodType<T>,
  options: RequestOptions<NoInfer<Path>>,
): Promise<T> {
  const { body, method, sessionId, signal, query } = options,
    url = apiPath(path, sessionId) + (query?.size ? `?${query.toString()}` : ""),
    headers = new Headers(options.headers);
  if (body !== undefined && !(body instanceof FormData)) {
    headers.set("content-type", "application/json");
  }
  const response = await fetch(url, {
      body: body instanceof FormData ? body : JSON.stringify(body),
      headers,
      method,
      signal,
    }),
    json: unknown = await response.json();
  if (!response.ok) {
    throw apiError(json, response.status, url);
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    throw new Error(
      localize("diagnostics:api.successResponseInvalid", {
        status: response.status.toString(),
      }),
      {
        cause: parsed.error,
      },
    );
  }
  return parsed.data;
}
function apiError(json: unknown, status: number, url: string) {
  const parsed = errorResponse.safeParse(json);
  if (!parsed.success) {
    return new Error(
      localize("diagnostics:api.errorResponseInvalid", { status: status.toString() }),
      { cause: parsed.error },
    );
  }
  const { code, message, details } = parsed.data.error;
  if (code === "AUTH_REQUIRED") {
    globalThis.dispatchEvent(new Event("omity:auth-required"));
  }
  return new ApiError(status, code, message, url, details);
}
