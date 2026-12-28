import { type BaseMessage, type ToolCall, ToolMessage } from "@langchain/core/messages";
import type { StructuredToolInterface } from "@langchain/core/tools";
import type { LangGraphRunnableConfig } from "@langchain/langgraph";
import { raceSignal } from "race-signal";

import { errorMessage } from "../failures/thrownValues";
import { requireCallId } from "../hooks/plan";
import { localize } from "../i18n/server";
import { findMcpStdioUnavailable } from "../infrastructure/mcp/client/availability";
import { rawFreeformInput } from "../runtime/tools/arguments";
import { isContentBlockArray } from "../runtime/tools/blocks";
import { redirectLargeToolOutput } from "../runtime/tools/redirect";
import { cancelledToolMessage } from "../runtime/tools/snapshots";
import type { Settings } from "../types";
import type { ToolExecutions } from "./toolExecutions";
interface ToolInvokerOptions {
  freeformToolParameters: ReadonlyMap<string, string>;
  sessionId: string;
  settings: Settings;
  toolExecutions?: ToolExecutions;
}
type ToolInvoker = (call: ToolCall, config: LangGraphRunnableConfig) => Promise<ToolMessage>;
export function createToolInvoker(
  tools: StructuredToolInterface[],
  options: ToolInvokerOptions,
): ToolInvoker {
  const byName = new Map(tools.map((tool) => [tool.name, tool]));
  return async (call, config) => {
    const callId = requireCallId(call),
      tool = byName.get(call.name);
    if (!tool) {
      throw new Error(localize("agent:tool.notFound", { toolName: call.name }));
    }
    const execution = options.toolExecutions?.begin(callId, config.signal);
    if (execution === "cancelledBeforeStart") {
      return cancelledToolMessage(callId, call.name);
    }
    const signal = execution?.signal ?? config.signal,
      outputOptions = {
        maxTokens: options.settings.toolOutput.maxTokens,
        sessionId: options.sessionId,
      };
    try {
      signal?.throwIfAborted();
      const raw: unknown = await raceSignal(
          tool.invoke(materializeFreeformInput(call, options.freeformToolParameters), {
            configurable: { ...config.configurable, sessionId: options.sessionId },
            signal,
            toolCall: call,
          }),
          signal,
        ),
        duration = execution?.cancellationDurationMs();
      execution?.complete();
      if (duration !== undefined) {
        return cancelledToolMessage(callId, call.name, duration);
      }
      const message = ToolMessage.isInstance(raw)
        ? raw
        : toolMessage(messageContent(raw), call, callId);
      return await redirectLargeToolOutput(message, outputOptions);
    } catch (error) {
      const duration = execution?.cancellationDurationMs();
      if (duration !== undefined) {
        return cancelledToolMessage(callId, call.name, duration);
      }
      if (config.signal?.aborted) {
        throw error;
      }
      const unavailable = findMcpStdioUnavailable(error);
      if (unavailable) {
        throw unavailable;
      }
      return redirectLargeToolOutput(
        toolMessage(errorMessage(error), call, callId, "error"),
        outputOptions,
      );
    } finally {
      execution?.complete();
    }
  };
}
function materializeFreeformInput(call: ToolCall, parameters: ReadonlyMap<string, string>) {
  const parameter = parameters.get(call.name);
  return parameter === undefined ? call.args : { [parameter]: rawFreeformInput(call.args) };
}
function toolMessage(
  content: BaseMessage["content"],
  call: ToolCall,
  callId: string,
  status?: "error",
) {
  return new ToolMessage({
    content,
    name: call.name,
    status,
    tool_call_id: callId,
  });
}
function messageContent(value: unknown): BaseMessage["content"] {
  if (typeof value === "string" || isContentBlockArray(value)) {
    return value;
  }
  return JSON.stringify(value);
}
