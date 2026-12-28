import type { LanguageModel } from "ai";

import { type ConversationMessage } from "./agent/messages/conversation";
import { buildAiModel, modelApi } from "./agent/model/provider";
import { type ModelStreamEvent, streamAiModel } from "./agent/model/request";
import { aiModelTools } from "./agent/model/tools";
import { createToolInvoker } from "./agent/toolExecution";
import type { ToolExecutions } from "./agent/toolExecutions";
import type { HookRuntime } from "./hooks/runtime";
import {
  type ModelToolDefinition,
  modelToolDefinitions,
} from "./infrastructure/mcp/tools/definitions";
import type { RuntimeTool } from "./runtime/tools/contract";
import type { Settings } from "./types";

export function createAgent({
  hooks,
  model,
  settings,
  toolDefinitions,
  toolExecutions,
  tools,
}: {
  hooks: HookRuntime;
  model?: LanguageModel;
  settings: Settings;
  toolDefinitions?: ModelToolDefinition[];
  toolExecutions?: ToolExecutions;
  tools: RuntimeTool[];
}) {
  const { freeformToolParameters, sessionId } = hooks,
    freeformToolNames = new Set(freeformToolParameters.keys()),
    provider = model ?? buildAiModel(settings),
    definitions = toolDefinitions ?? modelToolDefinitions(tools, freeformToolParameters),
    modelTools = aiModelTools(definitions, modelApi(settings));
  return {
    hooks,
    invokeTool: createToolInvoker(tools, {
      freeformToolParameters,
      sessionId,
      settings,
      toolExecutions,
    }),
    requestModel(
      messages: ConversationMessage[],
      signal: AbortSignal,
      waiting: () => void,
      write: (part: ModelStreamEvent) => Promise<void>,
    ) {
      return streamAiModel({
        freeformToolNames,
        messages,
        model: provider,
        sessionId,
        settings,
        signal,
        tools: modelTools,
        waiting,
        write,
      });
    },
  };
}
