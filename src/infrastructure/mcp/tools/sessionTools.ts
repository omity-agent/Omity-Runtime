import type { RuntimeTool } from "../../../domain/tools/contract";
import { type McpToolSnapshot, modelToolDefinitions } from "../../../domain/tools/definitions";
import type { SessionPlaceholders } from "../../configuration/placeholders";
import type { McpConfiguration } from "../configuration";
import type { sessionModelTools } from "./freeform";
import { applyMcpToolSnapshot } from "./frozenTools";
export interface LoadedMcp {
  configuration: McpConfiguration;
  close: () => Promise<void>;
  freeformToolParameters: ReadonlyMap<string, string>;
  modelTools: (session: Required<SessionPlaceholders>) => ReturnType<typeof sessionModelTools>;
  tools: RuntimeTool[];
}

export function snapshotMcpTools(
  mcp: LoadedMcp,
  session: { cwd: string; session: string },
  serverOverrides?: Record<string, boolean>,
): McpToolSnapshot {
  const tools = mcp.modelTools(session);
  return {
    serverOverrides,
    tools: modelToolDefinitions(tools, mcp.freeformToolParameters),
  };
}

export function emptyMcp(configuration: McpConfiguration, snapshot?: McpToolSnapshot): LoadedMcp {
  const configured = snapshot
    ? applyMcpToolSnapshot([], snapshot)
    : { freeformToolParameters: new Map<string, string>(), tools: [] };
  return {
    close: () => Promise.resolve(),
    configuration,
    freeformToolParameters: configured.freeformToolParameters,
    modelTools: () => configured.tools,
    tools: configured.tools,
  };
}
