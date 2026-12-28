import type { LanguageModel } from "ai";

import type { ToolExecutions } from "../../agent/cancellations";
import type { Agent } from "../../agent/contract";
import { createToolInvoker } from "../../agent/invoke";
import type { RunLogger } from "../../domain/logging";
import type { Settings } from "../../domain/settings/definition";
import type { RuntimeTool } from "../../domain/tools/contract";
import { type ModelToolDefinition, modelToolDefinitions } from "../../domain/tools/definitions";
import { HookRuntime } from "../../hooks/runtime";
import { resolveHookInput } from "../../infrastructure/configuration/hooks/variables";
import { tempDirectory } from "../../infrastructure/configuration/storagePaths";
import { buildAiModel, modelApi } from "../../infrastructure/model/provider";
import { streamAiModel } from "../../infrastructure/model/request";
import { aiModelTools } from "../../infrastructure/model/tools";
import { redirectLargeToolOutput } from "../../infrastructure/toolbox/largeOutput";
export function createAgent({
  cwd,
  freeformToolParameters = new Map<string, string>(),
  logger,
  tempKey,
  sessionId,
  model,
  settings,
  toolDefinitions,
  toolExecutions,
  tools,
}: {
  cwd: string;
  freeformToolParameters?: ReadonlyMap<string, string>;
  logger: RunLogger;
  tempKey: string;
  sessionId: string;
  model?: LanguageModel;
  settings: Settings;
  toolDefinitions?: ModelToolDefinition[];
  toolExecutions?: ToolExecutions;
  tools: RuntimeTool[];
}): Agent {
  const temp = tempDirectory(tempKey),
    hooks = new HookRuntime(
      settings.hooks,
      tools,
      (rule, toolOutputs) => resolveHookInput(rule, { cwd, temp, toolOutputs }),
      logger,
      sessionId,
      freeformToolParameters,
    ),
    freeformToolNames = new Set(freeformToolParameters.keys()),
    provider = model ?? buildAiModel(settings),
    definitions = toolDefinitions ?? modelToolDefinitions(tools, freeformToolParameters),
    modelTools = aiModelTools(definitions, modelApi(settings));
  return {
    hooks,
    invokeTool: createToolInvoker(tools, {
      freeformToolParameters,
      prepareOutput: (message) =>
        redirectLargeToolOutput(message, { maxTokens: settings.toolOutput.maxTokens, tempKey }),
      sessionId,
      toolExecutions,
    }),
    requestModel(messages, signal, waiting, write) {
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
