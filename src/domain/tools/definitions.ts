import type { JSONSchema7 } from "@ai-sdk/provider";

import type { RuntimeTool } from "./contract";
export interface ModelToolDefinition {
  deferLoading?: boolean;
  description: string;
  freeform: boolean;
  inputSchema: JSONSchema7;
  name: string;
}
export interface McpToolSnapshot {
  externalOnly?: boolean;
  serverOverrides?: Record<string, boolean>;
  tools: ModelToolDefinition[];
}
export function modelToolDefinitions(
  tools: RuntimeTool[],
  freeformToolParameters: ReadonlyMap<string, string>,
): ModelToolDefinition[] {
  return tools.map((tool) => ({
    ...(tool.deferLoading === true ? { deferLoading: true } : {}),
    description: tool.description,
    freeform: freeformToolParameters.has(tool.name),
    inputSchema: tool.inputSchema,
    name: tool.name,
  }));
}
export function emptyMcpToolSnapshot(): McpToolSnapshot {
  return {
    tools: [],
  };
}
