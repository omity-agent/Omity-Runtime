import { existsSync, readdirSync, statSync } from "node:fs";
import { resolve } from "node:path";

import { z } from "zod";

import { settingsProfileNameSchema } from "../../../domain/settings/profileNames";
import { localize } from "../../../i18n/server";
import { applicationAssetPath } from "../../applicationAssets";
import { readSettingsYamlValue } from "../placeholders";
import { userSettingsDirectory } from "./environment";
export const settingsProfileNamesSchema = z
  .array(settingsProfileNameSchema)
  .refine((names) => new Set(names).size === names.length, {
    error: () => localize("configuration:settings.duplicateProfile"),
  });
const bundledSettingsDirectory = applicationAssetPath(
  resolve(import.meta.dir, "../../../.."),
  "settings",
);
interface SettingsProfile {
  directory: string;
  name: string;
}
export interface SettingsContext {
  bundledDirectory: string;
  profiles: SettingsProfile[];
  root: string;
  userDirectory: string;
}
export function createSettingsContext(
  root = process.cwd(),
  userDirectory = userSettingsDirectory(),
  profileNames?: readonly string[],
): SettingsContext {
  const resolvedRoot = resolve(root),
    resolvedUserDirectory = resolve(userDirectory),
    selectionPath = resolve(resolvedUserDirectory, "profile.yaml"),
    names =
      profileNames ??
      (existsSync(selectionPath)
        ? settingsProfileNamesSchema.parse(readSettingsYamlValue(selectionPath))
        : []);
  return {
    bundledDirectory: bundledSettingsDirectory,
    profiles: resolveProfiles(resolvedUserDirectory, names),
    root: resolvedRoot,
    userDirectory: resolvedUserDirectory,
  };
}
export function selectSettingsProfiles(
  context: SettingsContext,
  profileNames: readonly string[],
): SettingsContext {
  return {
    ...context,
    profiles: resolveProfiles(context.userDirectory, profileNames),
  };
}
export function prioritizeSettingsProfile(
  context: SettingsContext,
  profileName?: string,
): SettingsContext {
  if (profileName === undefined) {
    return context;
  }
  const name = settingsProfileNameSchema.parse(profileName),
    profileNames = [...settingsProfileNames(context).filter((current) => current !== name), name];
  return selectSettingsProfiles(context, profileNames);
}
export function availableSettingsProfiles(context: SettingsContext) {
  const directory = resolve(context.userDirectory, "profiles");
  if (!existsSync(directory)) {
    return [];
  }
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => settingsProfileNameSchema.parse(entry.name))
    .toSorted((left, right) => left.localeCompare(right));
}
export function settingsProfileNames(context: SettingsContext) {
  return context.profiles.map(({ name }) => name);
}
function resolveProfiles(
  userDirectory: string,
  profileNames: readonly string[],
): SettingsProfile[] {
  return settingsProfileNamesSchema.parse(profileNames).map((name) => {
    const directory = resolve(userDirectory, "profiles", name);
    if (!existsSync(directory) || !statSync(directory).isDirectory()) {
      throw new Error(
        localize("configuration:settings.profileDirectoryMissing", {
          directory,
        }),
      );
    }
    return { directory, name };
  });
}
