import { lstatSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";

import { localize } from "../../i18n/server";
import { userDataDirectory } from "./settings/environment";
export function databasePath(storageDirectory = userDataDirectory()) {
  return resolve(storageDirectory, "conversations.sqlite");
}
export function tempDirectory(key: string) {
  return resolve(userDataDirectory(), "temp", ...key.split("/").map(safeId));
}
export function ensureTempDirectory(key?: string) {
  return checkDirectory(key, true);
}
export function checkTempParent(key: string) {
  const separator = key.lastIndexOf("/"),
    parent = separator === -1 ? undefined : key.slice(0, separator);
  checkDirectory(parent, false);
  return parent;
}
function checkDirectory(key: string | undefined, create: boolean) {
  let path = userDataDirectory();
  for (const segment of ["temp", ...(key === undefined ? [] : key.split("/"))]) {
    path = resolve(path, safeId(segment));
    if (create) {
      mkdirSync(path, { recursive: true });
    }
    const entry = lstatSync(path, { throwIfNoEntry: false });
    if (entry && (!entry.isDirectory() || entry.isSymbolicLink())) {
      throw new Error(localize("application:runtime.directoryMustBeReal"));
    }
  }
  return path;
}
export function safeId(value: string) {
  if (
    value.length === 0 ||
    value.length > 128 ||
    value === "." ||
    value === ".." ||
    !/^[a-zA-Z0-9._-]+$/.test(value)
  ) {
    throw new Error(localize("configuration:paths.idInvalid", { pathId: value }));
  }
  return value;
}
