import { partition } from "es-toolkit";

import { localize } from "../../../i18n/server";
import {
  inputSchemaContract,
  type RuntimeTool,
  type ToolResult,
} from "../../../runtime/tools/contract";
import { toolOutputParts } from "../../../runtime/tools/multimodal";
import type { McpOperations } from "../client/protocol";

type Result = Awaited<ReturnType<McpOperations["callTool"]>>;

export async function bindServerTools(client: McpOperations) {
  const tools: RuntimeTool[] = [],
    seen = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await client.listTools(cursor ? { cursor } : undefined);
    for (const definition of page.tools) {
      const { name, description, inputSchema } = definition;
      tools.push({
        description: description ?? "",
        execute: async (args, { signal }) => {
          const result = await client.callTool(
            { arguments: args, name },
            { signal, toolDefinition: definition },
          );
          return toolResult(result);
        },
        inputSchema: inputSchemaContract.parse({
          ...inputSchema,
          properties: inputSchema.properties ?? {},
        }),
        name,
      });
    }
    cursor = page.nextCursor;
    if (cursor) {
      if (seen.has(cursor)) {
        throw new Error(localize("mcp:tools.repeatedCursor"));
      }
      seen.add(cursor);
    }
  } while (cursor);
  return tools;
}

function toolResult(result: Result): ToolResult {
  const [resources, visible] = partition(result.content, (item) => item.type === "resource"),
    blocks = visible.map((item) =>
      item.type === "resource_link"
        ? {
            metadata: { name: item.name, title: item.title, uri: item.uri },
            mimeType: item.mimeType,
            type: "file" as const,
            url: item.uri,
          }
        : item,
    ),
    text = blocks.flatMap((item) => (item.type === "text" ? [item.text] : [])).join("\n");

  if (result.isError && !text.trim()) {
    blocks.unshift({ text: localize("mcp:tools.executionFailed"), type: "text" });
  }
  const parts = toolOutputParts(blocks);
  return {
    content: parts.length === 1 && parts[0]?.type === "text" ? parts[0].text : parts,
    resources,
    status: result.isError ? "error" : "success",
    structuredOutput: result.structuredContent,
  };
}
