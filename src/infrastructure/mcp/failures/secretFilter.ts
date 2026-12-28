import type { z } from "zod";

import { captureError, type ErrorDetails } from "../../../failures/details";
import type { McpFailure } from "../../../failures/mcpDiagnostics";
import type { McpConnection } from "../configuration/connections";
const sensitiveMcpKey =
  /(?:api[-_]?key|auth|token|secret|password|passwd|credential|private[-_]?key|cookie)/iu;
export function createSecretFilter(connection?: McpConnection) {
  const secrets = new Set<string>();
  function remember(value: string) {
    if (value) {
      secrets.add(value);
      secrets.add(encodeURIComponent(value));
    }
  }
  function rememberFields(fields: Iterable<[string, string]>, includeAuthPayload = false) {
    for (const [key, value] of fields) {
      if (sensitiveMcpKey.test(key)) {
        remember(value);
        if (includeAuthPayload) {
          remember(value.replace(/^(?:Bearer|Basic)\s+/iu, ""));
        }
      }
    }
  }
  if (connection?.kind === "stdio") {
    const { args, env } = connection.options;
    rememberFields(Object.entries(env ?? {}));
    for (const [index, argument] of args.entries()) {
      const separator = argument.search(/[=:]/u),
        key = separator < 0 ? argument : argument.slice(0, separator);
      if (
        (separator >= 0 || argument.startsWith("-")) &&
        /^(?:--?|\/)?[\w-]+$/u.test(key) &&
        sensitiveMcpKey.test(key)
      ) {
        remember(separator < 0 ? (args[index + 1] ?? "") : argument.slice(separator + 1));
      }
    }
  }
  if (connection?.kind === "http") {
    const url = new URL(connection.options.url);
    remember(url.username);
    remember(url.password);
    rememberFields(url.searchParams);
    rememberFields(Object.entries(connection.options.headers ?? {}), true);
  }
  const orderedSecrets = [...secrets].toSorted((left, right) => right.length - left.length);
  function text(value: string) {
    for (const secret of orderedSecrets) {
      value = value.replaceAll(secret, "[REDACTED]");
    }
    return value;
  }
  type Value = z.infer<z.ZodJSONSchema>;
  function redactFields(record: Record<string, Value>): Record<string, Value> {
    return Object.fromEntries(
      Object.entries(record).map(([key, value]) => [text(key), redact(value)]),
    );
  }
  function redact(value: Value): Value {
    if (typeof value === "string") {
      return text(value);
    }
    if (Array.isArray(value)) {
      return value.map(redact);
    }
    return value && typeof value === "object" ? redactFields(value) : value;
  }
  function sanitize({ name, message, cause, details }: ErrorDetails): ErrorDetails {
    return {
      message: text(message),
      name: text(name),
      ...(cause ? { cause: sanitize(cause) } : {}),
      ...(details ? { details: redactFields(details) } : {}),
    };
  }
  return {
    error(this: void, error: unknown) {
      const details = captureError(error);
      return orderedSecrets.length === 0 ? details : sanitize(details);
    },
    output(snapshot: NonNullable<McpFailure["stdout"]>) {
      return { ...snapshot, text: text(snapshot.text) };
    },
    text,
  };
}
