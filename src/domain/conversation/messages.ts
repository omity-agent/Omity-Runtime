import { randomUUID } from "node:crypto";

import { type AssistantModelMessage, assistantModelMessageSchema, type ToolCallPart } from "ai";
import { isJSONValue, isPlainObject } from "es-toolkit";
import { z } from "zod";

import { reportedUsageSchema, tokenCountSchema } from "./reportedTokens";
import { toolContentSchema } from "./toolContent";
type ModelPart = Exclude<AssistantModelMessage["content"], string>[number];
export type ToolCall = ToolCallPart & {
  input: string | Record<string, unknown>;
  providerExecuted?: false;
};
export type AssistantPart =
  | Extract<ModelPart, { type: "text" | "reasoning" | "tool-result" | "custom" }>
  | ToolCall
  | (ToolCallPart & { providerExecuted: true });
export function isLocalCall(part: AssistantPart): part is ToolCall {
  return part.type === "tool-call" && !part.providerExecuted;
}
export function localCalls(message: AssistantMessage) {
  return message.content.filter(isLocalCall);
}
export const toolCallSchema = z.object({
  input: z.union([z.string(), z.record(z.string(), z.json())]),
  toolCallId: z.string().min(1),
  toolName: z.string().min(1),
  type: z.literal("tool-call"),
});
function validParts(content: unknown) {
  const parsed = assistantModelMessageSchema.safeParse({ content, role: "assistant" });
  if (!parsed.success || typeof parsed.data.content === "string") {
    return false;
  }
  return parsed.data.content.every((part) => {
    if (part.type === "tool-call") {
      return (
        Boolean(part.toolCallId) &&
        Boolean(part.toolName) &&
        isJSONValue(part.input) &&
        (part.providerExecuted || typeof part.input === "string" || isPlainObject(part.input))
      );
    }
    return (
      part.type === "custom" ||
      part.type === "text" ||
      part.type === "reasoning" ||
      part.type === "tool-result"
    );
  });
}
const userSchema = z.strictObject({ content: z.string(), role: z.literal("user") });
export const assistantSchema = z.strictObject({
  content: z.custom<AssistantPart[]>(validParts),
  rawFinishReason: z.string().optional(),
  role: z.literal("assistant"),
  usage: reportedUsageSchema.optional(),
});
export const toolSchema = z.strictObject({
  builtInTool: z.literal("update_title").optional(),
  content: toolContentSchema,
  largeOutputTokens: tokenCountSchema.optional(),
  role: z.literal("tool"),
  status: z.enum(["success", "error"]),
  subagent: z
    .strictObject({
      end: z.int().positive(),
      logicalId: z.string().min(1),
      usage: z.array(z.strictObject({ hookId: z.string(), usedCount: z.int().nonnegative() })),
    })
    .optional(),
  toolCallId: z.string().min(1),
  toolName: z.string().min(1),
});
export const conversationSchema = z.discriminatedUnion("role", [
  userSchema,
  assistantSchema,
  toolSchema,
]);
export type ConversationEntry = z.infer<typeof conversationSchema>;
export type ConversationMessage = ConversationEntry & { id: string };
export type AssistantMessage = Extract<ConversationMessage, { role: "assistant" }>;
export type ToolMessage = Extract<ConversationMessage, { role: "tool" }>;
export function userMessage(content: string, id: string = randomUUID()): ConversationMessage {
  return { content, id, role: "user" };
}
export function assistantMessage(
  content: string | AssistantPart[],
  id: string = randomUUID(),
): AssistantMessage {
  return {
    content: typeof content === "string" ? [{ text: content, type: "text" }] : content,
    id,
    role: "assistant",
  };
}
export function toolMessage(
  toolCallId: string,
  toolName: string,
  content: ToolMessage["content"],
  status: ToolMessage["status"] = "success",
  id: string = randomUUID(),
): ToolMessage {
  return { content, id, role: "tool", status, toolCallId, toolName };
}
export interface ExecutionResult {
  message: ToolMessage;
  structuredOutput?: unknown;
}
export function inputMessageId(sessionId: string, inputId: number) {
  return `input:${sessionId}:${inputId.toString()}`;
}
