import { raceSignal } from "race-signal";

import { type ToolCall, type ToolMessage, toolMessage } from "../domain/conversation/messages";
import { rawFreeformInput } from "../domain/tools/arguments";
import type { RuntimeTool } from "../domain/tools/contract";
import { cancellationText } from "../domain/tools/snapshots";
import { RunFailure } from "../failures/details";
import { findMcpStdioUnavailable } from "../failures/mcpAvailability";
import { errorMessage } from "../failures/thrownValues";
import { localize } from "../i18n/server";
import type { ToolExecutions } from "./cancellations";
import type { Agent } from "./contract";
interface ToolInvokerOptions {
  freeformToolParameters: ReadonlyMap<string, string>;
  sessionId: string;
  prepareOutput: (message: ToolMessage) => Promise<ToolMessage>;
  toolExecutions?: ToolExecutions;
}
export function createToolInvoker(
  tools: RuntimeTool[],
  options: ToolInvokerOptions,
): Agent["invokeTool"] {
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
    const signal = execution?.signal ?? parent;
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
      if (result.subagent) {
        message.subagent = result.subagent;
      }
      if (tool.builtInTool) {
        message.builtInTool = tool.builtInTool;
      }
      return {
        message: await options.prepareOutput(message),
        structuredOutput: result.structuredOutput,
      };
    } catch (error) {
      const duration = execution?.cancellationDurationMs();
      if (duration !== undefined) {
        return cancelled(duration);
      }
      if (parent.aborted || error instanceof RunFailure) {
        throw error;
      }
      const unavailable = findMcpStdioUnavailable(error);
      if (unavailable) {
        throw unavailable;
      }
      return {
        message: await options.prepareOutput(
          toolMessage(callId, call.toolName, errorMessage(error), "error"),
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
