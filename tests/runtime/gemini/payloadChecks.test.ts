import { expect, test } from "bun:test";
import { rejects } from "node:assert/strict";

import { google } from "@ai-sdk/google";
import { HumanMessage } from "@langchain/core/messages";
import { generateText, Output } from "ai";
import { z } from "zod";

import { structuredRequestOptions } from "../../../src/agent/model/provider";
import { streamAiModel } from "../../../src/agent/model/request";
import { aiModelTools } from "../../../src/agent/model/tools";
import { anyValue } from "../../support/asymmetric";
import { echoDefinition, geminiApis, geminiWire } from "./endpointFixture";
import { replyStream, structuredReply } from "./exchangeSamples";

test.each([...geminiApis])(
  "%s supports tool-free streaming and structured prediction",
  async (api) => {
    await using wire = geminiWire(api, [replyStream(api), structuredReply(api)]);
    const response = await streamAiModel({
        messages: [new HumanMessage("Reply without tools")],
        sessionId: "no-tools",
        settings: wire.settings,
        tools: {},
      }),
      prediction = await generateText({
        ...structuredRequestOptions(wire.settings.model),
        maxRetries: 0,
        model: wire.model,
        output: Output.object({ schema: z.object({ reply: z.string() }) }),
        prompt: "Predict a reply",
      });
    expect(response.text).toBe("Finished");
    expect(prediction.output).toEqual({ reply: "predicted" });
    expect(wire.requests).toHaveLength(2);
    for (const { body, headers } of wire.requests) {
      expect(headers.get("x-goog-api-key")).toBe("gemini-test-key");
      expect(body).not.toHaveProperty("tools");
      expect(body).not.toHaveProperty("tool_choice");
      if (api === "interactions") {
        expect(body).toMatchObject({ generation_config: { thinking_level: "high" }, store: false });
        expect(body["generation_config"]).not.toHaveProperty("tool_choice");
      } else {
        expect(body).not.toHaveProperty("toolConfig");
      }
    }
    const body = wire.requests[1]?.body;
    expect(body).toMatchObject(
      api === "interactions"
        ? {
            response_format: [
              { mime_type: "application/json", schema: anyValue(Object), type: "text" },
            ],
          }
        : {
            generationConfig: {
              responseJsonSchema: anyValue(Object),
              responseMimeType: "application/json",
            },
          },
    );
  },
);
test.each([...geminiApis])(
  "%s surfaces HTTP errors without executing application tools",
  async (api) => {
    await using wire = geminiWire(api);
    await rejects(
      streamAiModel({
        messages: [new HumanMessage("Echo hello")],
        sessionId: "http-error",
        settings: wire.settings,
        tools: aiModelTools([echoDefinition], api),
      }),
      { message: /request captured/u },
    );
    expect(wire.requests).toHaveLength(1);
  },
);
test.each([...geminiApis])("%s rejects built-in tools before sending requests", async (api) => {
  await using wire = geminiWire(api);
  for (const tool of [
    google.tools.googleSearch({}),
    google.tools.codeExecution({}),
    google.tools.urlContext({}),
  ]) {
    await rejects(
      streamAiModel({
        messages: [new HumanMessage("Use a built-in tool")],
        sessionId: "blocked-tool",
        settings: wire.settings,
        tools: { built_in: tool },
      }),
      { message: /供应商内置工具已禁用/u },
    );
  }
  expect(wire.requests).toHaveLength(0);
});
test.each(["none", "xhigh", "max"] as const)(
  "Interactions rejects unsupported reasoning effort %s",
  async (reasoning_effort) => {
    await using wire = geminiWire("interactions");
    wire.settings.model.reasoning_effort = reasoning_effort;
    await rejects(
      streamAiModel({
        messages: [new HumanMessage("Think")],
        sessionId: "unsupported-reasoning",
        settings: wire.settings,
        tools: {},
      }),
      { message: /Gemini Interactions API 不支持 reasoning_effort/u },
    );
    expect(wire.requests).toHaveLength(0);
  },
);
test("Generate Content maps reasoning to a budget for Gemini 2.5", async () => {
  await using wire = geminiWire("generate-content");
  wire.settings.model.model = "gemini-2.5-flash";
  await rejects(
    streamAiModel({
      messages: [new HumanMessage("Think")],
      sessionId: "budget",
      settings: wire.settings,
      tools: {},
    }),
    { message: /request captured/u },
  );
  expect(wire.requests[0]?.body).toMatchObject({
    generationConfig: {
      thinkingConfig: { includeThoughts: true, thinkingBudget: anyValue(Number) },
    },
  });
  expect(wire.requests[0]?.body["generationConfig"]).not.toHaveProperty(
    "thinkingConfig.thinkingLevel",
  );
});
