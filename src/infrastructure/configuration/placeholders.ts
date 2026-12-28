import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { isPlainObject as isRecord } from "es-toolkit";
import { parseAllDocuments } from "yaml";

import { localize } from "../../i18n/server";
import { environmentName, environmentValue, portablePath } from "./configuredPath";
const embeddedPlaceholder = /\$\{(?<name>[^}]+)\}/g,
  exactPlaceholder = new RegExp(`^${embeddedPlaceholder.source}$`);
export interface SessionPlaceholders {
  cwd?: string;
  temp?: string;
}
interface PlaceholderResolution {
  matched: boolean;
  value?: unknown;
}
export interface PlaceholderBindings {
  deferSession?: boolean;
  deferred?: (name: string) => boolean;
  dynamic?: (name: string) => PlaceholderResolution;
  formatPath?: (path: string) => string;
  session?: SessionPlaceholders;
}
export interface PlaceholderOptions extends PlaceholderBindings {
  source: string;
}
export function namedPlaceholders(resolvers: Record<string, () => unknown>) {
  return (name: string): PlaceholderResolution => {
    const resolve = Object.hasOwn(resolvers, name) ? resolvers[name] : undefined;
    return resolve ? { matched: true, value: resolve() } : { matched: false };
  };
}
export function readSettingsText(path: string, options: PlaceholderBindings = {}) {
  const value = resolveString(readFileSync(path, "utf8"), options, path);
  if (typeof value !== "string") {
    throw new TypeError(localize("configuration:placeholders.textMustBeString", { path }));
  }
  return value;
}
export function readSettingsYamlValue(path: string): unknown {
  return readSettingsYamlFile(path).value;
}
export function readSettingsYamlFile(path: string) {
  const documents = parseAllDocuments(readFileSync(path, "utf8")),
    diagnostics = "empty" in documents ? [documents] : documents;
  for (const { errors, warnings } of diagnostics) {
    for (const warning of warnings) {
      console.warn(`${path}: ${warning.message}`);
    }
    if (errors.length > 0) {
      throw new AggregateError(
        errors,
        localize("configuration:placeholders.yamlParseFailed", { path }),
      );
    }
  }
  if (documents.length > 1) {
    throw new Error(localize("configuration:placeholders.multipleDocuments", { path }));
  }
  return {
    empty: "empty" in documents,
    value: ("empty" in documents ? null : documents[0]!.toJS()) as unknown,
  };
}
export function resolvePlaceholders(value: unknown, options: PlaceholderOptions): unknown {
  function visit(item: unknown, source: string): unknown {
    if (typeof item === "string") {
      return resolveString(item, options, source);
    }
    if (Array.isArray(item)) {
      return item.map((child, index) => visit(child, `${source}[${index.toString()}]`));
    }
    if (!isRecord(item)) {
      return item;
    }
    return Object.fromEntries(
      Object.entries(item).map(([key, child]) => [key, visit(child, `${source}.${key}`)]),
    );
  }
  return visit(value, options.source);
}
function appDataRoot() {
  if (process.platform === "win32") {
    const path = process.env["APPDATA"];
    if (!path) {
      throw new Error(localize("configuration:placeholders.appDataEnvironmentMissing"));
    }
    return path;
  }
  if (process.platform === "darwin") {
    return join(homedir(), "Library", "Application Support");
  }
  return process.env["XDG_DATA_HOME"] ?? join(homedir(), ".local", "share");
}
function resolveString(value: string, options: PlaceholderBindings, source: string) {
  const exact = exactPlaceholder.exec(value);
  if (exact) {
    return resolveVariable(exact[1]!, options, source);
  }
  return value.replaceAll(embeddedPlaceholder, (placeholder, name: string) => {
    const resolved = resolveVariable(name, options, source);
    if (!isScalar(resolved)) {
      throw new Error(
        localize("configuration:placeholders.nonScalarEmbedded", {
          path: source,
          placeholder,
        }),
      );
    }
    return String(resolved);
  });
}
function resolveVariable(name: string, options: PlaceholderBindings, source: string): unknown {
  if (name === "appData") {
    return portablePath(appDataRoot(), options.formatPath);
  }
  if (name === "cwd" || name === "temp") {
    const { session } = options,
      value = session && Object.hasOwn(session, name) ? session[name] : undefined;
    if (value !== undefined) {
      return portablePath(value, options.formatPath);
    }
    if (options.deferSession) {
      return formatPlaceholder(name);
    }
    throw new Error(
      localize("configuration:placeholders.sessionValueMissing", {
        path: source,
        placeholder: formatPlaceholder(name),
      }),
    );
  }
  const dynamic = options.dynamic?.(name);
  if (dynamic?.matched) {
    return dynamic.value;
  }
  if (options.deferred?.(name)) {
    return formatPlaceholder(name);
  }
  if (environmentName.test(name)) {
    const value = environmentValue(name, process.env, source);
    return options.formatPath?.(value) ?? value;
  }
  throw new Error(
    localize("configuration:placeholders.unknown", {
      path: source,
      placeholder: formatPlaceholder(name),
    }),
  );
}
function isScalar(value: unknown): value is string | number | boolean | null {
  return (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  );
}
export function formatPlaceholder(name: string) {
  return `\${${name}}`;
}
