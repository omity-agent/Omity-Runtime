import { set } from "es-toolkit/compat";
import { z } from "zod";

import type { ModelApi } from "../../domain/settings/adapters";
import type { ModelSettings } from "../../domain/settings/definition";
import { localize } from "../../i18n/server";
import { configureImageInputs } from "./messages/imagePrecision";
import { type ResponsesWebsocketSettings, sendResponsesWebsocket } from "./responsesWebsocket";
import { isStrictSchema } from "./tools/eligibility";
const modelToolPolicy = {
    allowedTypes: {
      completions: ["function"],
      "generate-content": ["functionDeclarations"],
      interactions: ["function"],
      messages: ["custom", "tool_search_tool_regex_20251119", "tool_search_tool_bm25_20251119"],
      responses: ["function", "custom", "tool_search"],
    },
    blockedOptions: [
      "web_search_options",
      "mcp_servers",
      "container",
      "environment",
      "agent",
      "agent_config",
    ],
  } as const,
  modelRequestSchema = z.looseObject({
    tools: z.array(z.looseObject({ type: z.string().optional() })).default([]),
  }),
  generateContentToolSchema = z.strictObject({
    functionDeclarations: z.array(z.looseObject({ name: z.string().min(1) })).min(1),
  }),
  objectSchema = z.record(z.string(), z.unknown());
type GenerationSettings = Pick<ModelSettings, "reasoning_effort" | "verbosity">;
const sdkEffort = z.enum(["none", "minimal", "low", "medium", "high", "xhigh", "max"]).optional(),
  sdkVerbosity = z.enum(["low", "medium", "high"]).optional(),
  effortPaths: Record<ModelApi, string> = {
    completions: "reasoning_effort",
    "generate-content": "generationConfig.thinkingConfig.thinkingLevel",
    interactions: "generation_config.thinking_level",
    messages: "output_config.effort",
    responses: "reasoning.effort",
  };
export function sdkGenerationOptions(model: GenerationSettings) {
  return {
    reasoningEffort: sdkEffort.safeParse(model.reasoning_effort).data,
    textVerbosity: sdkVerbosity.safeParse(model.verbosity).data,
  };
}
export function restrictedModelFetch(
  api: ModelApi,
  model: GenerationSettings & Partial<Pick<ModelSettings, "model">>,
  websocket?: ResponsesWebsocketSettings,
) {
  const { reasoningEffort, textVerbosity } = sdkGenerationOptions(model),
    restricted = async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init),
        body = modelRequestSchema.parse(await request.json());
      for (const tool of body.tools) {
        const types =
          api === "generate-content"
            ? Object.keys(tool)
            : [tool.type ?? (api === "messages" ? "custom" : undefined)];
        for (const type of types) {
          if (!modelToolPolicy.allowedTypes[api].some((allowed) => allowed === type)) {
            throw new Error(localize("agent:model.toolTypeDisabled", { toolType: String(type) }));
          }
        }
        if (api === "generate-content") {
          generateContentToolSchema.parse(tool);
        }
      }
      for (const name of modelToolPolicy.blockedOptions) {
        const value = body[name];
        if (value != null && !(Array.isArray(value) && value.length === 0)) {
          throw new Error(localize("agent:model.optionDisabled", { optionName: name }));
        }
      }
      if (api === "interactions" || api === "generate-content") {
        configureGeminiTools(body, api);
      } else if (body.tools.length === 0) {
        body["tool_choice"] = api === "messages" ? { type: "none" } : "none";
      } else {
        body["tool_choice"] ??= api === "messages" ? { type: "auto" } : "auto";
      }
      if (model.reasoning_effort !== reasoningEffort) {
        set(body, effortPaths[api], model.reasoning_effort);
      } else if (api === "completions" && reasoningEffort === undefined) {
        Reflect.deleteProperty(body, "reasoning_effort");
      }
      if (model.verbosity !== textVerbosity && (api === "responses" || api === "completions")) {
        set(body, api === "responses" ? "text.verbosity" : "verbosity", model.verbosity);
      }
      configureImageInputs(api, body, model.model ?? String(body["model"]));
      if (websocket) {
        return sendResponsesWebsocket(request, body, websocket);
      }
      const headers = new Headers(request.headers),
        serializedBody = JSON.stringify(body);
      headers.delete("content-length");
      return globalThis.fetch(
        new Request(request, { body: serializedBody, headers, method: request.method }),
        { body: serializedBody, method: request.method },
      );
    };
  return Object.assign(restricted, {
    preconnect() {
      throw new Error(localize("agent:model.preconnectUnsupported"));
    },
  });
}
function configureGeminiTools(body: z.infer<typeof modelRequestSchema>, api: ModelApi) {
  if (body.tools.length === 0) {
    Reflect.deleteProperty(body, "tools");
    return;
  }
  if (api === "interactions") {
    const configuration = objectSchema.parse(body["generation_config"] ?? {}),
      strict = body.tools.every((tool) =>
        isStrictSchema(objectSchema.parse(tool["parameters"]), "interactions"),
      );
    if (configuration["tool_choice"] === undefined || configuration["tool_choice"] === "auto") {
      configuration["tool_choice"] = strict ? "validated" : "auto";
    }
    body["generation_config"] = configuration;
    return;
  }
  const configuration = objectSchema.parse(body["toolConfig"] ?? {}),
    functionCalling = objectSchema.parse(configuration["functionCallingConfig"] ?? {});
  functionCalling["mode"] ??= "AUTO";
  configuration["functionCallingConfig"] = functionCalling;
  body["toolConfig"] = configuration;
}
