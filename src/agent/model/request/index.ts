import { AIMessage, type BaseMessage, HumanMessage } from "@langchain/core/messages";
import { type LanguageModel, streamText, type TextStreamPart, type ToolSet } from "ai";

import { ModelEmptyResponseError } from "../../../runtime/transientErrors";
import type { Settings } from "../../../types";
import { fromModelMessages } from "../../messages/decode";
import { toModelMessages } from "../../messages/encode";
import { buildAiModel, conversationRequestOptions, modelApi } from "../provider";
import { estimateCacheHitRate } from "../usage/cacheExpectation";
import { readReportedUsage } from "../usage/reportedTokens";
import { raceModelStreams } from "./race";
interface ModelRequestOptions {
  freeformToolNames?: ReadonlySet<string>;
  messages: BaseMessage[];
  model?: LanguageModel;
  sessionId: string;
  settings: Settings;
  signal?: AbortSignal;
  tools: ToolSet;
  waiting?: () => void;
  write?: (part: ModelStreamEvent) => void | Promise<void>;
}
export interface ModelStreamEvent {
  replacePrevious?: true;
  freeform?: true;
  part: TextStreamPart<ToolSet>;
}
export async function streamAiModel(options: ModelRequestOptions) {
  options.signal?.throwIfAborted();
  const model = options.model ?? buildAiModel(options.settings),
    api = modelApi(options.settings),
    modelMessages = toModelMessages(options.messages, api),
    estimatedCacheHitRate = estimateCacheHitRate(options.messages, modelMessages),
    turnId = options.messages.findLast((message) => HumanMessage.isInstance(message))?.id;
  return raceModelStreams(
    options.settings.model,
    options.signal,
    (abortSignal) => {
      options.waiting?.();
      const result = streamText({
        abortSignal,
        ...conversationRequestOptions(options.settings.model, options.sessionId, turnId),
        instructions: options.settings.agent.systemPrompt,
        maxRetries: 0,
        messages: modelMessages,
        model,
        onError: () => {},
        temperature: options.settings.model.temperature,
        tools: options.tools,
      });
      return {
        async finish() {
          const step = await result.finalStep,
            messages = fromModelMessages(step.response.messages, step.response.id, step.usage, api),
            response = messages.findLast((message) => AIMessage.isInstance(message));
          if (
            !response ||
            (!response.tool_calls?.length &&
              !response.text &&
              step.rawFinishReason !== "pause_turn")
          ) {
            throw new ModelEmptyResponseError();
          }
          response.response_metadata["rawFinishReason"] = step.rawFinishReason;
          response.response_metadata["usage"] = {
            ...readReportedUsage(response),
            estimatedCacheHitRate,
          };
          return response;
        },
        stream: result.stream,
      };
    },
    (part, replacePrevious) =>
      options.write?.({
        ...(replacePrevious ? { replacePrevious: true } : {}),
        ...(part.type === "tool-input-start" && options.freeformToolNames?.has(part.toolName)
          ? { freeform: true }
          : {}),
        part,
      }),
  );
}
