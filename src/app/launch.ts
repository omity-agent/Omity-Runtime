import { spawn } from "node:child_process";
import { once } from "node:events";
import { realpath, stat } from "node:fs/promises";
import { isIP } from "node:net";
import { dirname } from "node:path";

import type { FileLinkAction } from "../contracts/fileLinks";
import { localize } from "../i18n/server";
export function appUrl(host: string, port: number) {
  return `http://${urlHost(host)}:${port.toString()}/`;
}
export function openBrowser(url: string) {
  const child = launch(url, "open", true);
  child.once("error", (error) => {
    console.warn(localize("application:launch.browserOpenFailed", { message: error.message }));
  });
  child.unref();
}
export async function activateFileLink(path: string, action: FileLinkAction) {
  const resolved = await realpath(path),
    metadata = await stat(resolved);
  if (!metadata.isDirectory() && !metadata.isFile()) {
    throw new Error(localize("application:fileLinks.pathNotFileOrDirectory", { path: resolved }));
  }
  const child = launch(resolved, action, false);
  await once(child, "spawn");
  child.unref();
  return resolved;
}
function launch(target: string, action: FileLinkAction, windowsHide: boolean) {
  const [command, ...args] = launcher(target, action);
  return spawn(command, args, { detached: true, stdio: "ignore", windowsHide });
}
function launcher(target: string, action: FileLinkAction): [string, ...string[]] {
  const open = action === "open";
  switch (process.platform) {
    case "win32": {
      return open
        ? ["rundll32.exe", "url.dll,FileProtocolHandler", target]
        : ["explorer.exe", "/select,", target];
    }
    case "darwin": {
      return open ? ["open", target] : ["open", "-R", target];
    }
    default: {
      return ["xdg-open", open ? target : dirname(target)];
    }
  }
}
function urlHost(host: string) {
  if (host === "0.0.0.0" || host === "::") {
    return "127.0.0.1";
  }
  if (isIP(host) === 6) {
    return `[${host}]`;
  }
  return host;
}
