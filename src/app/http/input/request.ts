import { safeParse as parseContentType } from "fast-content-type-parse";
import { z } from "zod";

import { revisionHeaderSchema } from "../../../contracts/events";
import { localize } from "../../../i18n/server";
import { safeId } from "../../../infrastructure/configuration/storagePaths";
import { HttpError } from "../errors";
function isJsonContentType(header: string) {
  const { type } = parseContentType(header);
  return (
    type === "application/json" ||
    (type.startsWith("application/") && type.endsWith("+json") && type !== "application/+json")
  );
}
export async function limitedBody(request: Request, maxBytes: number, attachment: boolean) {
  function checkSize(size: number) {
    if (size > maxBytes) {
      throw new HttpError(
        413,
        localize(attachment ? "http:request.attachmentBodyTooLarge" : "http:request.bodyTooLarge", {
          maxBytes,
        }),
      );
    }
  }
  const { headers } = request;
  if (headers.has("content-length") && !headers.has("transfer-encoding")) {
    checkSize(Number(headers.get("content-length")));
    return request;
  }
  if (!request.body) {
    return request;
  }
  const buffer = new Bun.ArrayBufferSink();
  let size = 0;
  for await (const chunk of request.body) {
    size += chunk.byteLength;
    checkSize(size);
    buffer.write(chunk);
  }
  return new Response(buffer.end(), { headers });
}
export async function readJson(body: Request | Response): Promise<unknown> {
  if (!isJsonContentType(body.headers.get("content-type") ?? "")) {
    throw invalidBody();
  }
  try {
    return await body.json();
  } catch {
    throw invalidBody();
  }
}
export async function readForm(body: Request | Response) {
  let form: FormData;
  try {
    form = await body.formData();
  } catch {
    throw invalidBody();
  }
  return uniqueFields(form);
}
function invalidBody() {
  return new HttpError(400, localize("http:request.invalidBody"));
}
export function uniqueFields(fields: FormData | URLSearchParams) {
  const result = new Map<string, FormDataEntryValue>();
  for (const [key, value] of fields) {
    if (result.has(key)) {
      throw invalidBody();
    }
    result.set(key, value);
  }
  return Object.fromEntries(result);
}
export function validate<T>(schema: z.ZodType<T>, input: unknown) {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new HttpError(
      400,
      localize("http:request.invalidParameters", {
        issues: z.prettifyError(result.error),
      }),
    );
  }
  return result.data;
}
export function sessionId(request: Bun.BunRequest) {
  const value = request.params["sessionId"];
  if (value === undefined) {
    throw new HttpError(400, localize("http:request.sessionIdMissing"));
  }
  try {
    return safeId(value);
  } catch (error) {
    throw new HttpError(400, error instanceof Error ? error.message : String(error));
  }
}
export function readRevision(raw: string | null) {
  if (raw === null) {
    return undefined;
  }
  const revision = revisionHeaderSchema.safeParse(raw);
  if (!revision.success) {
    throw new HttpError(400, localize("http:request.invalidRevision"));
  }
  return revision.data;
}
