import { existsSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { deepmergeCustom } from "deepmerge-ts";
import { isPlainObject as isRecord } from "es-toolkit";

import { localize } from "../../../i18n/server";
import {
  type PlaceholderBindings,
  type PlaceholderOptions,
  readSettingsYamlFile,
  resolvePlaceholders,
} from "../placeholders";
import type { SettingsContext } from "./context";
const mergeSettings = deepmergeCustom({
  filterValues: false,
  mergeArrays: false,
  mergeMaps: false,
  mergeRecords(values, utils, meta) {
    const reset = values.findLastIndex((value) => Object.keys(value).length === 0);
    return utils.defaultMergeFunctions.mergeRecords(values.slice(Math.max(0, reset)), utils, meta);
  },
  mergeSets: false,
});
interface LayeredSettingsFile {
  path: string;
  value: unknown;
}
type SettingsScope = "global" | "profile";
type OverrideTransform = (value: unknown, override: unknown, directory: string) => unknown;
interface LayeredSettingsTransforms {
  beforePlaceholders?: (value: unknown) => unknown;
  override?: OverrideTransform;
}
function overrideDirectories(context: SettingsContext, scope: SettingsScope) {
  return scope === "global"
    ? [context.userDirectory]
    : context.profiles.map(({ directory }) => directory);
}
export function readLayeredSettingsYaml(
  context: SettingsContext,
  scope: SettingsScope,
  relativePath: string,
  placeholders: PlaceholderBindings = {},
  transforms: LayeredSettingsTransforms = {},
): LayeredSettingsFile | undefined {
  const layers = [
    { override: false, path: bundledYamlPath(context, relativePath) },
    ...overrideDirectories(context, scope).map((directory) => ({
      override: true,
      path: resolve(directory, relativePath),
    })),
  ]
    .filter(({ path }) => existsSync(path))
    .map((layer) => {
      const file = readSettingsYamlFile(layer.path);
      return Object.assign(layer, file, {
        empty: file.empty || (isRecord(file.value) && Object.keys(file.value).length === 0),
      });
    });
  if (layers.length === 0) {
    return undefined;
  }
  let value: unknown;
  for (const layer of layers) {
    if (!layer.empty) {
      value = value === undefined ? layer.value : mergeSettings(value, layer.value);
    }
  }
  const source = layers.at(-1)?.path;
  if (!source) {
    throw new Error(
      localize("configuration:settings.layerParseFailed", {
        path: relativePath,
      }),
    );
  }
  if (value === undefined) {
    value = {};
  }
  const prepared = transforms.beforePlaceholders ? transforms.beforePlaceholders(value) : value,
    options: PlaceholderOptions = { ...placeholders, source };
  let resolved = resolvePlaceholders(prepared, options);
  if (transforms.override) {
    for (const layer of layers.toReversed()) {
      if (layer.override && !layer.empty) {
        resolved = transforms.override(resolved, layer.value, dirname(layer.path));
      }
    }
  }
  return {
    path: source,
    value: resolved,
  };
}
export function bundledYamlPath(context: SettingsContext, relativePath: string) {
  return resolve(context.bundledDirectory, "defaults", relativePath);
}
export function requireLayeredSettingsYaml(
  context: SettingsContext,
  scope: SettingsScope,
  relativePath: string,
  placeholders: PlaceholderBindings = {},
  transforms: LayeredSettingsTransforms = {},
) {
  const file = readLayeredSettingsYaml(context, scope, relativePath, placeholders, transforms);
  if (!file) {
    throw new Error(
      localize("configuration:settings.fileMissing", {
        path: bundledYamlPath(context, relativePath),
      }),
    );
  }
  return file;
}
export function resolveLayeredSettingsText(
  context: SettingsContext,
  scope: SettingsScope,
  relativePath: string,
) {
  const directories = [context.bundledDirectory, ...overrideDirectories(context, scope)],
    path = directories
      .map((directory) => resolve(directory, relativePath))
      .findLast((candidate) => existsSync(candidate) && statSync(candidate).isFile());
  if (!path) {
    throw new Error(
      localize("configuration:settings.textFileMissing", {
        path: relativePath,
      }),
    );
  }
  return path;
}
