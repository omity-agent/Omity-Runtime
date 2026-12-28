import { z } from "zod";

import { localize } from "../../../i18n/server";
import type { RuntimeTool } from "../../../runtime/tools/contract";
import { resolvePlaceholders, type SessionPlaceholders } from "../../configuration/placeholders";
import { hasSessionDescription, sessionDescription } from "./descriptions";
interface FreeformMcpTools {
  parameters: ReadonlyMap<string, string>;
}
const toolJsonSchema = z.looseObject({
    properties: z.record(z.string(), z.unknown()),
  }),
  stringParameterSchema = z.looseObject({ type: z.literal("string") });
export function configureFreeformMcpTools(tools: RuntimeTool[], names: string[]): FreeformMcpTools {
  const toolsByName = new Map(tools.map((tool) => [tool.name, tool])),
    parameters = new Map<string, string>();
  for (const name of names) {
    const tool = toolsByName.get(name);
    if (!tool) {
      throw new Error(localize("mcp:freeform.configuredToolMissing", { toolName: name }));
    }
    parameters.set(name, singleStringParameter(tool));
  }
  return {
    parameters,
  };
}
export function sessionModelTools(
  tools: RuntimeTool[],

  session: Required<SessionPlaceholders>,
) {
  return tools.map((tool) => {
    if (!hasSessionDescription(tool)) {
      return tool;
    }
    const description = resolveDescription(sessionDescription(tool), tool.name, session);
    return { ...tool, description };
  });
}
function singleStringParameter(tool: RuntimeTool) {
  const parsed = toolJsonSchema.safeParse(tool.inputSchema),
    entries = parsed.success ? Object.entries(parsed.data.properties) : [];
  if (entries.length !== 1) {
    throw new Error(
      localize("mcp:freeform.inputParameterCountInvalid", {
        parameterCount: entries.length.toString(),
        toolName: tool.name,
      }),
    );
  }
  const [entry] = entries;
  if (!entry) {
    throw new Error(localize("mcp:freeform.inputParameterMissing", { toolName: tool.name }));
  }
  const [parameter, definition] = entry;
  if (!parameter) {
    throw new Error(localize("mcp:freeform.inputParameterNameMissing", { toolName: tool.name }));
  }
  if (!stringParameterSchema.safeParse(definition).success) {
    throw new Error(
      localize("mcp:freeform.inputParameterTypeInvalid", {
        parameterName: parameter,
        toolName: tool.name,
      }),
    );
  }
  return parameter;
}
function resolveDescription(
  description: string,
  name: string,
  session: Required<SessionPlaceholders>,
) {
  const resolved = resolvePlaceholders(description, {
    session,
    source: localize("mcp:freeform.descriptionLabel", { toolName: name }),
  });
  if (typeof resolved !== "string") {
    throw new TypeError(localize("mcp:freeform.descriptionNotString", { toolName: name }));
  }
  return resolved;
}
