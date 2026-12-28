import { type BaseMessage, ToolMessage } from "@langchain/core/messages";

import { localize } from "../../i18n/server";
import { structuredToolOutput } from "../../infrastructure/mcp/tools/structured";
export interface HookToolOutput {
  output: unknown;
  structuredOutput?: unknown;
}
export type OutputSource = HookToolOutput | { position: number; structuredOutput?: unknown };
export function resolveOutputs(outputs: OutputSource[], messages: BaseMessage[]): HookToolOutput[] {
  return outputs.map((source) => {
    if ("output" in source) {
      return source;
    }
    const { position, ...metadata } = source,
      message = messages[position];
    if (!message || !ToolMessage.isInstance(message)) {
      throw new Error(localize("hooks:plan.invalid"));
    }
    return { ...metadata, output: message.content };
  });
}
export function readToolOutput(message: ToolMessage, position?: number): OutputSource {
  const structuredOutput = structuredToolOutput(message.artifact);
  return {
    ...(position === undefined ? { output: message.content } : { position }),
    ...(structuredOutput === undefined ? {} : { structuredOutput }),
  };
}
