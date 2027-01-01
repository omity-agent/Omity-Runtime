import { z } from "zod";

import { toolOutputSnapshotSchema } from "../../domain/conversation/toolContent";
import { streamEventSchema } from "../../domain/execution/streamEvent";
import { controlSchema, runStatusSchema } from "../../domain/session/control";
import { errorDetailsSchema } from "../../failures/details";
const integer = z.number().int(),
  toolCallSchema = z.object({
    id: z.string(),
    index: integer.nonnegative(),
    input: z.unknown(),
    inputText: z.string().optional(),
    inputTokens: integer.nonnegative(),
    messageId: z.string().optional(),
    name: z.string(),
    providerExecuted: z.literal(true).optional(),
    rawInput: z.string().optional(),
    temporary: z.literal(true).optional(),
  }),
  tokenUsageSchema = z.object({
    cacheReadTokens: integer.nonnegative().optional(),
    estimatedCacheHitRate: z.number().min(0).max(1).optional(),
    inputTokens: integer.nonnegative().optional(),
    outputTokens: integer.nonnegative().optional(),
  }),
  displayPartSchema = z.discriminatedUnion("type", [
    z.object({ type: z.literal("content"), content: z.string() }),
    z.object({ type: z.literal("reasoning"), content: z.string(), messageId: z.string() }),
    z.object({
      type: z.literal("tool"),
      call: toolCallSchema,
      key: z.string(),
      batch: z.object({ messageId: integer.positive(), complete: z.boolean() }),
    }),
  ]),
  recordSchema = z.object({
    createdAt: integer,
    id: integer.nonnegative(),
    inputId: integer.positive().nullable(),
    sourceId: z.string().optional(),
    tokenCount: integer.nonnegative().nullable().optional(),
    toolCallId: z.string().optional(),
    toolOutputs: z.record(z.string(), toolOutputSnapshotSchema).optional(),
    usage: tokenUsageSchema.optional(),
    batchSize: integer.positive().optional(),
  }),
  textRecord = recordSchema.extend({ content: z.string() }),
  messageSchema = z.discriminatedUnion("role", [
    recordSchema.extend({
      role: z.literal("assistant"),
      content: z.union([z.string(), z.array(displayPartSchema)]),
      copyContent: z.string().optional(),
    }),
    textRecord.extend({ role: z.literal("user") }),
    textRecord.extend({ role: z.literal("system") }),
    textRecord.extend({ role: z.literal("tool") }),
  ]),
  queueSchema = z.object({
    content: z.string(),
    error: errorDetailsSchema.nullable(),
    id: integer.positive(),
    runId: z.number().int().positive().optional(),
    status: runStatusSchema,
    submissionId: z.string().nullable().optional(),
    userMessageId: integer.positive().nullable().optional(),
  });
export const reasoningTranslationSchema = z.object({
  messageId: z.string().min(1),
  source: z.string(),
  targetLanguage: z.string().min(1),
  translated: z.string(),
});
export const transcriptBaseHeader = "x-omity-transcript-revision";
export const transcriptResponseSchema = z.object({
  control: controlSchema,
  events: z.array(streamEventSchema),
  messageOffset: integer.nonnegative().nullable(),
  messages: z.array(messageSchema),
  queue: z.array(queueSchema),
  reasoningTranslations: z.array(reasoningTranslationSchema),
  transcriptRevision: integer.nonnegative(),
});
export type DisplayPart = z.infer<typeof displayPartSchema>;
export type DisplayMessage = z.infer<typeof messageSchema>;
export type DisplayToolCall = z.infer<typeof toolCallSchema>;
export type ReasoningTranslation = z.infer<typeof reasoningTranslationSchema>;
export type TokenUsage = z.infer<typeof tokenUsageSchema>;
export type TranscriptResponse = z.infer<typeof transcriptResponseSchema>;
export type TranscriptSnapshot = Omit<TranscriptResponse, "messageOffset">;
