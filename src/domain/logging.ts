import { z } from "zod";
export const logLevelSchema = z.enum(["debug", "info", "warn", "error"]);
export type LogLevel = z.infer<typeof logLevelSchema>;
export type RunLogger = Record<LogLevel, (message: string, data?: unknown) => void> & {
  child(title: string): () => void;
};
