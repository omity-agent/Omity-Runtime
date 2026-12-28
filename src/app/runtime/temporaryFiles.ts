import type { Database } from "bun:sqlite";
import filesystem from "node:fs/promises";
import { join } from "node:path";

import { localize } from "../../i18n/server";
import {
  ensureTempDirectory,
  tempDirectory,
} from "../../infrastructure/configuration/storagePaths";
import { referencedFolders } from "../../infrastructure/database/session/folders";
export async function clearAgentTemporaryFiles(db: Database, key: string) {
  const tempDir = tempDirectory(key),
    protectedPaths = new Set<string>(),
    skipped: string[] = [],
    warn = (path: string, error: unknown) => {
      skipped.push(path);
      console.warn(localize("application:runtime.cleanupSkipped"), path, error);
    },
    removeEntry = async (path: string): Promise<boolean> => {
      try {
        const entry = await filesystem.lstat(path);
        if (entry.isDirectory() && !entry.isSymbolicLink()) {
          if (!(await clearDirectory(path))) {
            return false;
          }
          if (protectedPaths.has(path)) {
            return false;
          }
          await filesystem.rmdir(path);
        } else {
          await filesystem.unlink(path);
        }
        return true;
      } catch (error) {
        warn(path, error);
        return false;
      }
    },
    clearDirectory = async (path: string) => {
      const entries = await filesystem.readdir(path);
      let complete = true;
      for (const name of entries) {
        if (!(await removeEntry(join(path, name)))) {
          complete = false;
        }
      }
      return complete;
    };
  try {
    for (const { path } of referencedFolders(db, key).all()) {
      protectedPaths.add(ensureTempDirectory(path));
    }
    await clearDirectory(tempDir);
  } catch (error) {
    warn(tempDir, error);
  }
  return { skipped };
}
