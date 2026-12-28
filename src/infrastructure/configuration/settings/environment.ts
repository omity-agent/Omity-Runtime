import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { config as loadDotenv } from "dotenv";

import { localize } from "../../../i18n/server";
import { resolveConfiguredPath } from "../configuredPath";
export function userDataDirectory() {
  const configured = process.env["OMITY_HOME"];
  return configured ? resolveConfiguredPath(process.cwd(), configured) : join(homedir(), ".omity");
}
function userEnvironmentPath() {
  return join(userDataDirectory(), ".env");
}
export function loadUserEnvironment(path = userEnvironmentPath()) {
  if (!existsSync(path)) {
    return;
  }
  const result = loadDotenv({ override: false, path, quiet: true });
  if (result.error) {
    throw new Error(localize("configuration:settings.userEnvironmentLoadFailed", { path }), {
      cause: result.error,
    });
  }
}
export function userSettingsDirectory() {
  return join(userDataDirectory(), "settings");
}
