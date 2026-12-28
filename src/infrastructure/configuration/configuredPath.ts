import { homedir } from "node:os";
import { isAbsolute, relative, resolve, sep } from "node:path";

import untildify from "untildify";

import { localize } from "../../i18n/server";
const identifier = "[A-Za-z_][A-Za-z0-9_]*",
  captureName = `(?<name>${identifier})`,
  workspaceVariables = [
    /%(?<name>[^%]+)%/g,
    new RegExp(`\\$env:${captureName}`, "gi"),
    new RegExp(`\\$\\{${captureName}\\}`, "g"),
    new RegExp(`\\$${captureName}`, "g"),
  ];
export const environmentName = new RegExp(`^${identifier}$`);
export function resolveConfiguredPath(root: string, path: string) {
  const expanded = untildify(path);
  return isAbsolute(expanded) ? resolve(expanded) : resolve(root, expanded);
}
export function isWithin(parent: string, path: string) {
  return !outsideRoot(relative(parent, path));
}
function outsideRoot(path: string) {
  return path === ".." || path.startsWith(`..${sep}`) || isAbsolute(path);
}
export function abbreviateHomePath(path: string) {
  if (!isAbsolute(path)) {
    return path;
  }
  const fromHome = relative(homedir(), path);
  if (fromHome === "") {
    return "~";
  }
  if (outsideRoot(fromHome)) {
    return path;
  }
  return `~/${portablePath(fromHome)}`;
}
export function portablePath(path: string, format?: (path: string) => string) {
  return (format?.(path) ?? path).replaceAll("\\", "/");
}
export function normalizeWorkspacePath(
  input: string,
  base = process.cwd(),
  env: NodeJS.ProcessEnv = process.env,
) {
  let path = input.trim();
  while (path.length >= 2 && /^(?<quote>["'\u0060])[\s\S]*\k<quote>$/u.test(path)) {
    path = path.slice(1, -1).trim();
  }
  if (!path) {
    throw new Error(localize("configuration:workspace.empty"));
  }
  const expand = (_: string, name: string) => environmentValue(name, env);
  for (const pattern of workspaceVariables) {
    path = path.replaceAll(pattern, expand);
  }
  const expanded = untildify(path);
  return resolve(
    base,
    process.platform === "win32" && /^[A-Za-z]:$/u.test(expanded) ? `${expanded}\\` : expanded,
  );
}
export function environmentValue(name: string, env: NodeJS.ProcessEnv, source?: string) {
  const exact = Object.hasOwn(env, name) ? env[name] : undefined;
  if (exact !== undefined) {
    return exact;
  }
  if (source !== undefined) {
    throw new Error(
      localize("configuration:placeholders.environmentMissing", {
        path: source,
        variableName: name,
      }),
    );
  }
  const lower = name.toLowerCase(),
    key = Object.keys(env).find((candidate) => candidate.toLowerCase() === lower),
    value = key === undefined ? undefined : env[key];
  if (value === undefined) {
    throw new Error(localize("configuration:workspace.environmentMissing", { variableName: name }));
  }
  return value;
}
