import type { ToolExecutions } from "../../agent/cancellations";
import { restoreSessionOverrides } from "../../domain/session/snapshot";
import { localize } from "../../i18n/server";
import { normalizeWorkspacePath } from "../../infrastructure/configuration/configuredPath";
import { resolvePromptTemp } from "../../infrastructure/configuration/prompts/compose";
import {
  selectSettingsProfiles,
  type SettingsContext,
} from "../../infrastructure/configuration/settings/context";
import { loadSettings } from "../../infrastructure/configuration/settings/load";
import { ensureTempDirectory } from "../../infrastructure/configuration/storagePaths";
import type { AgentDatabase } from "../../infrastructure/database/agentDatabase";
import { readDefinitionRecord } from "../../infrastructure/database/records/session/metadata";
import { readTempKey } from "../../infrastructure/database/session/folders";
import { Logger } from "../../infrastructure/logging/logger";
import type { HostContext } from "../../runtime/context";
import { hostLoop } from "../../runtime/loop";
import type { AppMcp } from "../runtime/resources/toolPool";
import { createAgent } from "./createAgent";
import type { RunningHost } from "./observation";
export async function runSessionHost({
  db,
  mcp,
  ready,
  sessionId,
  settingsContext,
  toolExecutions,
  workspace,
  ...runtime
}: Pick<HostContext, "controller" | "notifications" | "observer" | "sessionId" | "stopping"> & {
  db: AgentDatabase;
  mcp: AppMcp;
  ready: () => void;
  settingsContext: SettingsContext;
  toolExecutions: ToolExecutions;
  workspace: string;
}) {
  const { cwd, definition, profiles, settings, temp, tempKey } = loadSessionRuntime(
      db,
      sessionId,
      workspace,
      settingsContext,
    ),
    loadedTools = await mcp.loadSession(sessionId, profiles, definition.prefix.tools, cwd),
    logger = new Logger(settings.logging.level),
    tools = loadedTools.modelTools({ cwd, temp }),
    available = new Set(["agent", ...tools.map((tool) => tool.name)]),
    agent = createAgent({
      cwd,
      freeformToolParameters: loadedTools.freeformToolParameters,
      logger,
      sessionId,
      settings: definition.delegation
        ? {
            ...settings,
            hooks: settings.hooks.filter(
              (rule) => available.has(rule.tool) && available.has(rule.target),
            ),
          }
        : settings,
      tempKey,
      toolDefinitions: definition.prefix.tools.tools,
      toolExecutions,
      tools,
    });
  runtime.controller.signal.throwIfAborted();
  ready();
  await hostLoop({ ...runtime, agent, db, logger, sessionId, settings });
}
export function loadSessionRuntime(
  db: AgentDatabase,
  sessionId: string,
  workspace: string,
  baseContext: SettingsContext,
) {
  const { root } = baseContext,
    cwd = normalizeWorkspacePath(workspace, root),
    profiles = db.profiles(sessionId),
    tempKey = readTempKey(db.db, sessionId),
    temp = ensureTempDirectory(tempKey),
    definition = readDefinitionRecord(db.db, sessionId),
    { prefix } = definition,
    toolPath = temp.replaceAll("\\", "/");
  prefix.systemPrompt = resolvePromptTemp(prefix.systemPrompt, temp);
  for (const tool of prefix.tools.tools) {
    tool.description = tool.description.replaceAll("${temp}", () => toolPath);
  }
  const settingsContext = selectSettingsProfiles(baseContext, profiles),
    settings = restoreSessionOverrides(
      loadSettings(root, {
        cwd,
        prompt: { content: definition.prefix.systemPrompt, kind: "snapshot" },
        settingsContext,
        temp,
      }),
      definition,
    );
  return { cwd, definition, profiles, settings, temp, tempKey };
}
export async function stopAtRecoveryBoundary({ done, force }: RunningHost, timeoutMs: number) {
  const deadline = Promise.withResolvers<false>(),
    timer = setTimeout(() => deadline.resolve(false), timeoutMs);
  try {
    const stopped = await Promise.race([done.then(() => true), deadline.promise]);
    if (!stopped) {
      force.abort(new Error(localize("application:hosts.recoveryBoundaryTimeout")));
    }
    await done;
  } finally {
    clearTimeout(timer);
  }
}
export async function settleHost(
  execution: Promise<unknown>,
  signal: AbortSignal,
  release: () => Promise<unknown>,
) {
  const failures: unknown[] = [];
  try {
    await execution;
  } catch (error) {
    if (!signal.aborted || error !== signal.reason) {
      failures.push(error);
    }
  }
  try {
    await release();
  } catch (error) {
    failures.push(error);
  }
  if (failures.length === 0) {
    return undefined;
  }
  return {
    cause:
      failures.length === 1
        ? failures[0]
        : new AggregateError(failures, localize("application:hosts.shutdownFailed")),
  };
}
