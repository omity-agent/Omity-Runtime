import type { JSONSchema7 } from "@ai-sdk/provider";
import { isJSONObject } from "es-toolkit";
import { z } from "zod";

import type { ToolMessage } from "../conversation/messages";
import type { ToolContent } from "../conversation/toolContent";
export const inputSchemaContract = z.custom<JSONSchema7>(
  (value) =>
    isJSONObject(value) &&
    value["type"] === "object" &&
    isJSONObject(value["properties"]) &&
    Object.values(value["properties"]).every(
      (property) => typeof property === "boolean" || isJSONObject(property),
    ),
);
export interface ToolContext {
  callId: string;
  sessionId: string;
  signal: AbortSignal;
}
export interface ToolResult {
  subagent?: ToolMessage["subagent"];
  content: ToolContent;
  status: "success" | "error";
  structuredOutput?: unknown;
  resources?: readonly unknown[];
}
export interface RuntimeTool {
  name: string;
  description: string;
  inputSchema: JSONSchema7;
  deferLoading?: boolean;
  builtInTool?: "update_title";
  execute: (input: Record<string, unknown>, context: ToolContext) => Promise<ToolResult>;
}
export function defineTool<S extends z.ZodObject>(
  run: (input: z.output<S>, context: ToolContext) => string | Promise<string | ToolResult>,
  definition: { name: string; description?: string; schema: S; builtInTool?: "update_title" },
): RuntimeTool {
  const { schema, description = "", ...metadata } = definition,
    { $schema, ...inputSchema } = z.toJSONSchema(schema, { io: "input", target: "draft-7" });
  return {
    ...metadata,
    description,
    async execute(input, context) {
      const result = await run(schema.parse(input), context);
      return typeof result === "string" ? { content: result, status: "success" } : result;
    },
    inputSchema: inputSchemaContract.parse(inputSchema),
  };
}
