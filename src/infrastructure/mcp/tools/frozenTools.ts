import type { RuntimeTool } from "../../../domain/tools/contract";
import type { McpToolSnapshot } from "../../../domain/tools/definitions";
import { localize } from "../../../i18n/server";
import { configureFreeformMcpTools } from "./freeform";
export function applyMcpToolSnapshot(tools: RuntimeTool[], snapshot: McpToolSnapshot) {
  const toolsByName = new Map(tools.map((tool) => [tool.name, tool])),
    frozenNames = new Set<string>(),
    frozenTools = snapshot.tools.map((definition) => {
      if (frozenNames.has(definition.name)) {
        throw new Error(
          localize("mcp:definitions.duplicateFrozenTool", {
            toolName: definition.name,
          }),
        );
      }
      frozenNames.add(definition.name);
      const tool = toolsByName.get(definition.name);
      if (!tool) {
        throw new Error(
          localize("mcp:definitions.frozenToolMissing", {
            toolName: definition.name,
          }),
        );
      }
      return { ...tool, deferLoading: definition.deferLoading === true };
    }),
    freeformToolParameters = configureFreeformMcpTools(
      frozenTools,
      snapshot.tools.filter(({ freeform }) => freeform).map(({ name }) => name),
    ).parameters;
  return { freeformToolParameters, tools: frozenTools };
}
