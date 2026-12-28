import type { ToolExecutions } from "../../agent/cancellations";
import { restoreSessionOverrides } from "../../domain/session/snapshot";
import { localize } from "../../i18n/server";
import { normalizeWorkspacePath } from "../../infrastructure/configuration/configuredPath";
import { resolveSessionPaths } from "../../infrastructure/configuration/sessionPaths";
import {
  selectSettingsProfiles,
  type SettingsContext,
} from "../../infrastructure/configuration/settings/context";
import { loadSettings } from "../../infrastructure/configuration/settings/load";
import type { AgentDatabase } from "../../infrastructure/database/agentDatabase";
import { readDefinitionRecord } from "../../infrastructure/database/records/session/metadata";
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
  const { cwd, definition, profiles, settings } = loadSessionRuntime(
      db,
      sessionId,
      workspace,
      settingsContext,
    ),
    loadedTools = await mcp.loadSession(sessionId, profiles, definition.prefix.tools, cwd),
    { dir: session } = resolveSessionPaths(sessionId),
    logger = new Logger(settings.logging.level),
    tools = loadedTools.modelTools({ cwd, session }),
    available = new Set(["agent", ...tools.map((tool) => tool.name)]),
    agent = createAgent({
      cwd,
      freeformToolParameters: loadedTools.freeformToolParameters,
      logger,
      session,
      sessionId,
      settings: definition.delegation
        ? {
            ...settings,
            hooks: settings.hooks.filter(
              (rule) => available.has(rule.tool) && available.has(rule.target),
            ),
          }
        : settings,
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
    definition = readDefinitionRecord(db.db, sessionId),
    settingsContext = selectSettingsProfiles(baseContext, profiles),
    settings = restoreSessionOverrides(
      loadSettings(root, {
        cwd,
        prompt: { content: definition.prefix.systemPrompt, kind: "snapshot" },
        sessionId,
        settingsContext,
      }),
      definition,
    );
  return { cwd, definition, profiles, settings };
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
