import { ToolMessage } from "@langchain/core/messages";
import {
  DynamicStructuredTool,
  type StructuredToolInterface,
  type ToolRunnableConfig,
} from "@langchain/core/tools";
import { partition } from "es-toolkit";

import { localize } from "../../../i18n/server";
import type { McpOperations } from "../client/protocol";

type Result = Awaited<ReturnType<McpOperations["callTool"]>>;

export async function bindServerTools(client: McpOperations) {
  const tools: StructuredToolInterface[] = [],
    seen = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await client.listTools(cursor ? { cursor } : undefined);
    for (const definition of page.tools) {
      const { name, description, inputSchema, annotations } = definition;
      tools.push(
        new DynamicStructuredTool({
          description: description ?? "",
          func: async (args: Record<string, unknown>, _manager, config) => {
            const result = await client.callTool(
              { arguments: args, name },
              { signal: config?.signal, toolDefinition: definition },
            );
            return toolResult(result, config);
          },
          metadata: { annotations },
          name,
          schema: { ...inputSchema, properties: inputSchema.properties ?? {} },
        }),
      );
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

function toolResult(result: Result, config?: ToolRunnableConfig) {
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
    call = config?.toolCall,
    text = blocks.flatMap((item) => (item.type === "text" ? [item.text] : [])).join("\n");
  if (result.isError && !call?.id) {
    throw new Error(text.trim() ? text : localize("mcp:tools.executionFailed"));
  }
  if (result.isError && !text.trim()) {
    blocks.unshift({ text: localize("mcp:tools.executionFailed"), type: "text" });
  }
  const [first] = blocks,
    content = blocks.length === 1 && first?.type === "text" ? first.text : blocks;
  if (!call?.id) {
    return content;
  }
  const artifact: unknown[] = [...resources];
  for (const block of visible) {
    const { _meta: metadata } = block;
    if (block.type === "resource_link" || block.annotations || metadata) {
      artifact.push({ data: block, type: "mcp_content" });
    }
  }
  if (result.structuredContent !== undefined) {
    artifact.push({ data: result.structuredContent, type: "mcp_structured_content" });
  }
  const { _meta: metadata } = result;
  if (metadata) {
    artifact.push({ data: metadata, type: "mcp_meta" });
  }
  return new ToolMessage({
    artifact,
    content,
    name: call.name,
    status: result.isError ? "error" : "success",
    tool_call_id: call.id,
  });
}
