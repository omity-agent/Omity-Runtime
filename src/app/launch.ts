import { realpath, stat } from "node:fs/promises";
import { isIP } from "node:net";

import open from "open";
import revealFile from "reveal-file";

import type { FileLinkAction } from "../contracts/fileLinks";
import { errorMessage } from "../failures/thrownValues";
import { localize } from "../i18n/server";
export function appUrl(host: string, port: number) {
  return `http://${urlHost(host)}:${port.toString()}/`;
}
export function openBrowser(url: string) {
  open(url).catch((error: unknown) => {
    console.warn(
      localize("application:launch.browserOpenFailed", { message: errorMessage(error) }),
    );
  });
}
export async function activateFileLink(path: string, action: FileLinkAction) {
  const resolved = await realpath(path),
    metadata = await stat(resolved);
  if (!metadata.isDirectory() && !metadata.isFile()) {
    throw new Error(localize("application:fileLinks.pathNotFileOrDirectory", { path: resolved }));
  }
  if (action === "open") {
    await open(resolved);
  } else {
    await revealFile(resolved);
  }
  return resolved;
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
