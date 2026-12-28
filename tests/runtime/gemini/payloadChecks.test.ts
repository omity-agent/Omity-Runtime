import { expect, test } from "bun:test";
import { rejects } from "node:assert/strict";

import { google } from "@ai-sdk/google";
import { generateText, Output } from "ai";
import { z } from "zod";

import { structuredRequestOptions } from "../../../src/agent/model/provider";
import { aiModelTools } from "../../../src/agent/model/tools";
import { contentToText } from "../../../src/runtime/content";
import { anyValue } from "../../support/asymmetric";
import { echoDefinition, geminiApis, geminiWire } from "./endpointFixture";
import { replyStream, structuredReply } from "./exchangeSamples";
test.each([...geminiApis])(
  "%s supports tool-free streaming and structured prediction",
  async (api) => {
    await using wire = geminiWire(api, [replyStream(api), structuredReply(api)]);
    const response = await wire.requestModel({}, "Reply without tools"),
      prediction = await generateText({
        ...structuredRequestOptions(wire.settings.model),
        maxRetries: 0,
        model: wire.model,
        output: Output.object({ schema: z.object({ reply: z.string() }) }),
        prompt: "Predict a reply",
      });
    expect(contentToText(response.content)).toBe("Finished");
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
    await rejects(wire.requestModel(aiModelTools([echoDefinition], api), "Echo hello"), {
      message: /request captured/u,
    });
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
    await rejects(wire.requestModel({ built_in: tool }, "Use a built-in tool"), {
      message: /供应商内置工具已禁用/u,
    });
  }
  expect(wire.requests).toHaveLength(0);
});
test.each(["none", "xhigh", "max"] as const)(
  "Interactions rejects unsupported reasoning effort %s",
  async (reasoning_effort) => {
    await using wire = geminiWire("interactions");
    wire.settings.model.reasoning_effort = reasoning_effort;
    await rejects(wire.requestModel({}, "Think"), {
      message: /Gemini Interactions API 不支持 reasoning_effort/u,
    });
    expect(wire.requests).toHaveLength(0);
  },
);
test("Generate Content maps reasoning to a budget for Gemini 2.5", async () => {
  await using wire = geminiWire("generate-content");
  wire.settings.model.model = "gemini-2.5-flash";
  await rejects(wire.requestModel({}, "Think"), { message: /request captured/u });
  expect(wire.requests[0]?.body).toMatchObject({
    generationConfig: {
      thinkingConfig: { includeThoughts: true, thinkingBudget: anyValue(Number) },
    },
  });
  expect(wire.requests[0]?.body["generationConfig"]).not.toHaveProperty(
    "thinkingConfig.thinkingLevel",
  );
});
