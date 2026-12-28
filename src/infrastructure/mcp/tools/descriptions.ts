import { resolve } from "node:path";

import { localize } from "../../../i18n/server";
import type { RuntimeTool } from "../../../runtime/tools/contract";
import { isWithin, resolveConfiguredPath } from "../../configuration/configuredPath";
import { readSettingsText } from "../../configuration/placeholders";
type McpToolNameOverrides = Record<string, string>;
type McpToolDescriptionOverrides = Record<string, string>;
const sessionDescriptions = new WeakMap<RuntimeTool, string>();
export function renameMcpTools(tools: RuntimeTool[], overrides: McpToolNameOverrides) {
  indexMcpTools(tools);
  const names = new Map(Object.entries(overrides)),
    finalNames = new Set<string>();
  for (const tool of tools) {
    const name = names.get(tool.name) ?? tool.name;
    if (name === "agent") {
      throw new Error(localize("mcp:descriptions.agentNameForbidden"));
    }
    if (finalNames.has(name)) {
      throw new Error(localize("mcp:descriptions.renameCollision", { toolName: name }));
    }
    finalNames.add(name);
  }
  for (const tool of tools) {
    tool.name = names.get(tool.name) ?? tool.name;
  }
  return tools;
}
export function overrideMcpToolDescriptions(
  tools: RuntimeTool[],
  overrides: McpToolDescriptionOverrides,
  root: string,
  sessionPromptRoots = [resolve(root, "settings", "prompts")],
) {
  const toolsByName = indexMcpTools(tools),
    descriptions = new Map<string, { allowSession: boolean; value: string }>();
  for (const [name, configuredPath] of Object.entries(overrides)) {
    if (!toolsByName.has(name)) {
      throw new Error(localize("mcp:descriptions.overrideTargetMissing", { toolName: name }));
    }
    const path = resolveConfiguredPath(root, configuredPath),
      allowSession = sessionPromptRoots.some((directory) => isWithin(directory, path));
    let description: string;
    try {
      description = readSettingsText(path, { deferSession: allowSession }).trimEnd();
    } catch (error) {
      throw new Error(
        localize("mcp:descriptions.overrideReadFailed", {
          path,
          toolName: name,
        }),
        { cause: error },
      );
    }
    if (description.length === 0) {
      throw new Error(
        localize("mcp:descriptions.overrideEmpty", {
          path,
          toolName: name,
        }),
      );
    }
    descriptions.set(name, { allowSession, value: description });
  }
  for (const [name, description] of descriptions) {
    const tool = toolsByName.get(name);
    if (!tool) {
      throw new Error(localize("mcp:descriptions.overrideReferenceMissing", { toolName: name }));
    }
    tool.description = description.value;
    if (description.allowSession) {
      sessionDescriptions.set(tool, description.value);
    }
  }
  return tools;
}
export function hasSessionDescription(tool: RuntimeTool) {
  return sessionDescriptions.has(tool);
}
export function sessionDescription(tool: RuntimeTool) {
  const description = sessionDescriptions.get(tool);
  if (description === undefined) {
    throw new Error(
      localize("mcp:descriptions.sessionDescriptionMissing", { toolName: tool.name }),
    );
  }
  return description;
}
function indexMcpTools(tools: RuntimeTool[]) {
  const toolsByName = new Map<string, RuntimeTool>();
  for (const tool of tools) {
    if (toolsByName.has(tool.name)) {
      throw new Error(
        localize("mcp:descriptions.duplicateToolName", {
          toolName: tool.name,
        }),
      );
    }
    toolsByName.set(tool.name, tool);
  }
  return toolsByName;
}
