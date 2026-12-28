import { z } from "zod";
export const modelAdapterSchema = z.enum([
  "responses-sse",
  "responses-websocket",
  "completions",
  "messages",
  "interactions",
  "generate-content",
]);

export type ModelAdapter = z.infer<typeof modelAdapterSchema>;
export type ModelApi =
  "responses" | "completions" | "messages" | "interactions" | "generate-content";
