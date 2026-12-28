import { mkdirSync } from "node:fs";

import type { SessionInfo } from "../../contracts/events";
import type { BootstrapResponse } from "../../contracts/results";
import type { AppSettings } from "../../domain/settings/definition";
import {
  availableSettingsProfiles,
  createSettingsContext,
  type SettingsContext,
} from "../../infrastructure/configuration/settings/context";
import { userDataDirectory } from "../../infrastructure/configuration/settings/environment";
import { loadAppSettings } from "../../infrastructure/configuration/settings/load";
import { databasePath } from "../../infrastructure/configuration/storagePaths";
import { AgentDatabase } from "../../infrastructure/database/agentDatabase";
import { AppRegistry } from "../registry";
export interface ControllerOptions {
  settings?: AppSettings;
  settingsContext?: SettingsContext;
}
export function prepareController(root: string, options: ControllerOptions) {
  const settingsContext = options.settingsContext ?? createSettingsContext(root),
    settings = options.settings ?? loadAppSettings(settingsContext),
    directory = userDataDirectory();
  mkdirSync(directory, { recursive: true });
  const database = new AgentDatabase(databasePath(directory));
  try {
    database.recoverInterruptedRuns();
    const registry = new AppRegistry(database.db);
    return { database, registry, settings, settingsContext };
  } catch (error) {
    database.close();
    throw error;
  }
}
export function bootstrapPayload(
  cwd: string,
  settings: AppSettings,
  context: SettingsContext,
  sessions: SessionInfo[],
  stateId: string,
): BootstrapResponse {
  return {
    attachments: settings.attachments,
    cwd,
    frontend: settings.frontend,
    profiles: { available: availableSettingsProfiles(context) },
    sessions,
    stateId,
  };
}
