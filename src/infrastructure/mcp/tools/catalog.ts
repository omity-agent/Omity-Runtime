import { omit } from "es-toolkit";

import type { RuntimeTool } from "../../../domain/tools/contract";
import { type McpToolSnapshot } from "../../../domain/tools/definitions";
import { DomainError } from "../../../failures/domain";
import { localize } from "../../../i18n/server";
import { createSettingsContext, type SettingsContext } from "../../configuration/settings/context";
import type { Logger } from "../../logging/logger";
import { type BuiltInToolOptions, loadBuiltInTools } from "../../toolbox/loadBuiltIns";
import { McpClientPool } from "../client/pool";
import {
  type McpConfiguration,
  readProfileMcpConfiguration,
  readSessionMcpConfiguration,
} from "../configuration";
import type { ToolboxOverrides } from "../configuration/selection";
import { createMcpLoadError, McpLoadError, reportMcpFailure } from "../failures/reportConstruction";
import { loadServerTools } from "../loadServers";
import { renameMcpTools } from "./descriptions";
import { sessionModelTools } from "./freeform";
import { applyMcpToolSnapshot } from "./frozenTools";
import { emptyMcp, type LoadedMcp } from "./sessionTools";
export interface LoadMcpOptions extends BuiltInToolOptions, ToolboxOverrides {
  cwd?: string;
}
export function loadMcp(
  root: string,
  logger: Logger,
  context = createSettingsContext(root),
  options: LoadMcpOptions = {},
): Promise<LoadedMcp> {
  return initializeCatalog(logger, context, options);
}
export function loadSessionMcp(
  logger: Logger,
  context: SettingsContext,
  snapshot: McpToolSnapshot,
  options: LoadMcpOptions = {},
) {
  return initializeCatalog(logger, context, options, snapshot);
}
async function initializeCatalog(
  logger: Logger,
  context: SettingsContext,
  options: LoadMcpOptions,
  snapshot?: McpToolSnapshot,
): Promise<LoadedMcp> {
  try {
    const configuration = snapshot
      ? readSessionMcpConfiguration(context, snapshot)
      : readProfileMcpConfiguration(context, options);
    return await loadMcpConfiguration(configuration, logger, context, options, snapshot);
  } catch (error) {
    if (error instanceof McpLoadError || error instanceof DomainError) {
      throw error;
    }
    throw createMcpLoadError([reportMcpFailure(error, { stage: "configuration" })]);
  }
}
async function loadMcpConfiguration(
  configuration: McpConfiguration,
  logger: Logger,
  context: SettingsContext,
  options: LoadMcpOptions,
  snapshot?: McpToolSnapshot,
) {
  const names = Object.keys(configuration.mcpServers),
    builtInTools = loadBuiltInTools(configuration.toolboxes, options);
  if (names.length === 0 && builtInTools.length === 0) {
    logger.info(localize("mcp:catalog.noEnabledServers"));
    return emptyMcp(configuration, snapshot);
  }
  return connectMcp(
    configuration,
    names,
    context,
    logger,
    builtInTools,
    options.cwd ?? context.root,
    snapshot,
  );
}
async function connectMcp(
  configuration: McpConfiguration,
  names: string[],
  context: SettingsContext,
  logger: Logger,
  builtInTools: RuntimeTool[],
  cwd: string,
  snapshot?: McpToolSnapshot,
): Promise<LoadedMcp> {
  const end = logger.child(localize("mcp:catalog.loadingTools"));
  let pool: McpClientPool | undefined;
  try {
    const connections = Object.fromEntries(
        Object.entries(configuration.mcpServers).map(([name, connection]) => [
          name,
          omit(connection, [
            "defer_loading",
            "excludedTools",
            "freeformToolInputs",
            "prefixToolNameWithServerName",
            "toolDescriptionOverrides",
          ]),
        ]),
      ),
      connectedPool = new McpClientPool(connections, configuration, logger, cwd);
    pool = connectedPool;
    const catalog = await loadServerTools(connectedPool, configuration.mcpServers, {
        context,
        customize: snapshot === undefined,
        cwd,
      }),
      availableTools = [...builtInTools, ...catalog.tools],
      namedTools = renameMcpTools(availableTools, configuration.toolNameOverrides),
      configured = snapshot
        ? applyMcpToolSnapshot(namedTools, snapshot)
        : {
            freeformToolParameters: new Map(
              [...catalog.freeformToolParameters].map(([tool, parameter]) => [
                configuration.toolNameOverrides[tool] ?? tool,
                parameter,
              ]),
            ),
            tools: namedTools,
          },
      { freeformToolParameters, tools } = configured;
    logger.info(localize("mcp:catalog.toolsLoaded"), {
      servers: names,
      tools: tools.map((tool) => tool.name),
    });
    return {
      close: () => connectedPool.close(),
      configuration,
      freeformToolParameters,
      modelTools: snapshot ? () => tools : (session) => sessionModelTools(tools, session),
      tools,
    };
  } catch (error) {
    const failures = [error];
    try {
      await pool?.close();
    } catch (cleanupError) {
      failures.push(reportMcpFailure(cleanupError, { stage: "cleanup" }));
    }
    throw createMcpLoadError(failures);
  } finally {
    end();
  }
}
