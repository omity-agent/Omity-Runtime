import type { ExecutionResult } from "../conversation/messages";
export interface HookToolOutput {
  output: unknown;
  structuredOutput?: unknown;
}
export function readToolOutput({ message, structuredOutput }: ExecutionResult): HookToolOutput {
  return { output: message.content, structuredOutput };
}
