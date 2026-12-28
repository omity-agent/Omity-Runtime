import { type ConversationMessage } from "../../agent/messages/conversation";
import type { ExecutionResult } from "../../agent/toolExecution";
import { localize } from "../../i18n/server";
export interface HookToolOutput {
  output: unknown;
  structuredOutput?: unknown;
}
export type OutputSource = HookToolOutput | { position: number; structuredOutput?: unknown };
export function resolveOutputs(
  outputs: OutputSource[],
  messages: ConversationMessage[],
): HookToolOutput[] {
  return outputs.map((source) => {
    if ("output" in source) {
      return source;
    }
    const { position, ...metadata } = source,
      message = messages[position];
    if (!message || message?.role !== "tool") {
      throw new Error(localize("hooks:plan.invalid"));
    }
    return { ...metadata, output: message.content };
  });
}
export function readToolOutput(
  { message, structuredOutput }: ExecutionResult,
  position?: number,
): OutputSource {
  return {
    ...(position === undefined ? { output: message.content } : { position }),
    ...(structuredOutput === undefined ? {} : { structuredOutput }),
  };
}
