import { errorChain } from "../../../failures/thrownValues";
import { localize } from "../../../i18n/server";
const processExitedCode = "MCP_STDIO_PROCESS_EXITED",
  unavailableCode = "MCP_STDIO_UNAVAILABLE";
export class McpStdioProcessExitedError extends Error {
  readonly code = processExitedCode;
  override readonly name = "McpStdioProcessExitedError";
  constructor(
    readonly diagnostics?: string,
    readonly operation?: string,
    cause?: unknown,
  ) {
    super(localize("mcp:client.processExited"), cause === undefined ? undefined : { cause });
  }
}
export class McpStdioUnavailableError extends Error {
  readonly code = unavailableCode;
  override readonly name = "McpStdioUnavailableError";
  constructor(
    readonly serverName: string,
    readonly maxAttempts: number,
    cause?: unknown,
  ) {
    super(
      localize("mcp:client.unavailableAfterRestarts", {
        count: maxAttempts,
        serverName,
      }),
      cause === undefined ? undefined : { cause },
    );
  }
}
export function findMcpStdioUnavailable(error: unknown): McpStdioUnavailableError | undefined {
  for (const current of errorChain(error, ({ errors }) => (Array.isArray(errors) ? errors : []))) {
    if (current instanceof McpStdioUnavailableError) {
      return current;
    }
  }
  return undefined;
}
