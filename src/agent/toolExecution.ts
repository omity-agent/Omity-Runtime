import { raceSignal } from "race-signal";

import { errorMessage } from "../failures/thrownValues";
import { localize } from "../i18n/server";
import { findMcpStdioUnavailable } from "../infrastructure/mcp/client/availability";
import { rawFreeformInput } from "../runtime/tools/arguments";
import type { RuntimeTool } from "../runtime/tools/contract";
import { redirectLargeToolOutput } from "../runtime/tools/redirect";
import { cancellationText } from "../runtime/tools/snapshots";
import type { Settings } from "../types";
import { type ToolCall, type ToolMessage, toolMessage } from "./messages/conversation";
import type { ToolExecutions } from "./toolExecutions";
interface ToolInvokerOptions {
  freeformToolParameters: ReadonlyMap<string, string>;
  sessionId: string;
  settings: Settings;
  toolExecutions?: ToolExecutions;
}
export interface ExecutionResult {
  message: ToolMessage;
  structuredOutput?: unknown;
}
type ToolInvoker = (call: ToolCall, signal: AbortSignal) => Promise<ExecutionResult>;
export function createToolInvoker(tools: RuntimeTool[], options: ToolInvokerOptions): ToolInvoker {
  const byName = new Map(tools.map((tool) => [tool.name, tool]));
  return async (call, parent) => {
    const callId = call.toolCallId,
      tool = byName.get(call.toolName);
    if (!tool) {
      throw new Error(localize("agent:tool.notFound", { toolName: call.toolName }));
    }
    const cancelled = (duration?: number) => ({
        message: toolMessage(callId, call.toolName, cancellationText(duration), "error"),
      }),
      execution = options.toolExecutions?.begin(callId, parent);
    if (execution === "cancelledBeforeStart") {
      return cancelled();
    }
    const signal = execution?.signal ?? parent,
      outputOptions = {
        maxTokens: options.settings.toolOutput.maxTokens,
        sessionId: options.sessionId,
      };
    try {
      signal.throwIfAborted();
      const result = await raceSignal(
          tool.execute(materializeFreeformInput(call, options.freeformToolParameters), {
            callId,
            sessionId: options.sessionId,
            signal,
          }),
          signal,
        ),
        duration = execution?.cancellationDurationMs();
      execution?.complete();
      if (duration !== undefined) {
        return cancelled(duration);
      }
      const message = toolMessage(callId, call.toolName, result.content, result.status);
      if (tool.builtInTool) {
        message.builtInTool = tool.builtInTool;
      }
      return {
        message: await redirectLargeToolOutput(message, outputOptions),
        structuredOutput: result.structuredOutput,
      };
    } catch (error) {
      const duration = execution?.cancellationDurationMs();
      if (duration !== undefined) {
        return cancelled(duration);
      }
      if (parent.aborted) {
        throw error;
      }
      const unavailable = findMcpStdioUnavailable(error);
      if (unavailable) {
        throw unavailable;
      }
      return {
        message: await redirectLargeToolOutput(
          toolMessage(callId, call.toolName, errorMessage(error), "error"),
          outputOptions,
        ),
      };
    } finally {
      execution?.complete();
    }
  };
}
function materializeFreeformInput(call: ToolCall, parameters: ReadonlyMap<string, string>) {
  const parameter = parameters.get(call.toolName);
  if (parameter !== undefined) {
    return { [parameter]: rawFreeformInput(call.input) };
  }
  if (typeof call.input === "string") {
    throw new TypeError(
      localize("agent:stream.structuredInputNotObject", { toolName: call.toolName }),
    );
  }
  return call.input;
}
