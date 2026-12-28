import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogle } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModelV4CallOptions, SharedV4ProviderOptions } from "@ai-sdk/provider";

import type { ModelApi } from "../../domain/settings/adapters";
import type { ModelSettings, Settings } from "../../domain/settings/definition";
import { localize } from "../../i18n/server";
import { conversationHeaders } from "../openai/conversationHeaders";
import { createCodexConnection } from "../openai/oauthConnection";
import { restrictedModelFetch, sdkGenerationOptions } from "./restrictedFetch";
export function buildAiModel(settings: Settings) {
  return buildConfiguredAiModel(settings.model);
}
export function buildConfiguredAiModel(model: ModelSettings) {
  const api = configuredModelApi(model);
  if (api === "messages") {
    return createAnthropic(providerOptions(model))(model.model);
  }
  if (api === "interactions" || api === "generate-content") {
    const provider = createGoogle(providerOptions(model));
    return api === "interactions" ? provider.interactions(model.model) : provider(model.model);
  }
  const provider = createOpenAI(providerOptions(model));
  return api === "completions" ? provider.chat(model.model) : provider.responses(model.model);
}
export function conversationRequestOptions(
  model: Settings["model"],
  sessionId: string,
  turnId?: string,
): {
  headers?: Record<string, string>;
  reasoning?: LanguageModelV4CallOptions["reasoning"];
  providerOptions: SharedV4ProviderOptions;
} {
  const api = configuredModelApi(model);
  if (api === "messages" || api === "interactions" || api === "generate-content") {
    return structuredRequestOptions(model);
  }
  const promptCacheKey = model.promptCacheKey ?? sessionId,
    openai = {
      ...sdkGenerationOptions(model),
      forceReasoning: model.reasoning_effort !== undefined,
      promptCacheKey,
      store: false,
    };
  return api === "completions"
    ? { providerOptions: { openai } }
    : {
        ...(model.adapter === "codex"
          ? { headers: conversationHeaders({ promptCacheKey, sessionId, turnId }) }
          : {}),
        providerOptions: {
          openai: {
            ...openai,
            include: ["reasoning.encrypted_content"],
            reasoningSummary: openai.forceReasoning ? "detailed" : undefined,
          },
        },
      };
}
export function structuredRequestOptions(model: ModelSettings): {
  reasoning?: LanguageModelV4CallOptions["reasoning"];
  providerOptions: SharedV4ProviderOptions;
} {
  const api = configuredModelApi(model),
    options = sdkGenerationOptions(model),
    { reasoningEffort: effort } = options;
  if (api === "generate-content") {
    return {
      providerOptions: { google: { thinkingConfig: { includeThoughts: true } } },
      reasoning: effort,
    };
  }
  if (api === "interactions") {
    if (effort === "none" || effort === "xhigh" || effort === "max") {
      throw new Error(localize("agent:model.interactionsReasoningEffortUnsupported", { effort }));
    }
    return {
      providerOptions: {
        google: { store: false, thinkingLevel: effort, thinkingSummaries: "auto" },
      },
    };
  }
  if (api === "messages") {
    if (effort === "minimal") {
      throw new Error(localize("agent:model.structuredReasoningEffortUnsupported"));
    }
    return {
      providerOptions: {
        anthropic:
          model.reasoning_effort === undefined
            ? {}
            : effort === "none"
              ? { thinking: { type: "disabled" } }
              : { effort, thinking: { display: "summarized", type: "adaptive" } },
      },
    };
  }
  return {
    providerOptions: {
      openai: { ...options, forceReasoning: model.reasoning_effort !== undefined, store: false },
    },
  };
}
export function modelApi(settings: Settings): ModelApi {
  return configuredModelApi(settings.model);
}
function configuredModelApi(model: ModelSettings): ModelApi {
  switch (model.adapter) {
    case "codex":
    case "responses-sse":
    case "responses-websocket": {
      return "responses";
    }
    case "completions":
    case "messages":
    case "interactions":
    case "generate-content": {
      return model.adapter;
    }
    default: {
      throw new Error(localize("agent:model.adapterBranchMissing"));
    }
  }
}
function providerOptions(model: ModelSettings) {
  if (model.adapter === "codex") {
    const connection = createCodexConnection({ retryDelayMs: model.retryDelayMs });
    return {
      apiKey: connection.apiKey,
      baseURL: connection.baseURL,
      fetch: restrictedModelFetch("responses", model, connection.websocket),
    };
  }
  const apiKey = process.env[model.apiKeyEnv];
  if (!apiKey) {
    throw new Error(
      localize("agent:model.apiKeyEnvironmentMissing", { variableName: model.apiKeyEnv }),
    );
  }
  const transport = model.adapter === "responses-websocket" ? { apiKey } : undefined;
  return {
    apiKey,
    ...(model.baseURL ? { baseURL: model.baseURL } : {}),
    fetch: restrictedModelFetch(configuredModelApi(model), model, transport),
  };
}
