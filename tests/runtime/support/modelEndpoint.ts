import { rejects } from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { generateText, Output, type ToolSet } from "ai";
import { encode } from "eventsource-encoder";
import { z } from "zod";

import { userMessage } from "../../../src/domain/conversation/messages";
import type { ModelAdapter } from "../../../src/domain/settings/adapters";
import {
  buildConfiguredAiModel,
  structuredRequestOptions,
} from "../../../src/infrastructure/model/provider";
import { streamAiModel } from "../../../src/infrastructure/model/request";
import { testSettings } from "../../support/configuration";
import { scopedEnvironment } from "../../support/scopedEnvironment";
interface CapturedRequest {
  body: Record<string, unknown>;
  headers: Headers;
  path: string;
}
export function eventStream(events: Record<string, unknown>[], done = false) {
  const data = events.map((item) =>
    encode({
      data: JSON.stringify(item),
      event: typeof item["type"] === "string" ? item["type"] : undefined,
    }),
  );
  if (done) {
    data.push(encode({ data: "[DONE]" }));
  }
  return new Response(data.join(""), { headers: { "content-type": "text/event-stream" } });
}
export function modelEndpoint(adapter: ModelAdapter, modelName: string, responses: Response[]) {
  const gemini = adapter === "generate-content" || adapter === "interactions",
    requests: CapturedRequest[] = [],
    apiKeyEnv = `WIRE_MODEL_${randomUUID()}`,
    server = Bun.serve({
      async fetch(request) {
        const body = z.record(z.string(), z.unknown()).parse(await request.json()),
          response = responses[requests.length];
        requests.push({ body, headers: request.headers, path: new URL(request.url).pathname });
        if (response) {
          return response;
        }
        const message = "request captured";
        return Response.json(
          gemini
            ? { error: { code: 400, message, status: "INVALID_ARGUMENT" } }
            : { error: { message, type: "invalid_request_error" }, type: "error" },
          { status: 400 },
        );
      },
      hostname: "127.0.0.1",
      port: 0,
    }),
    environment = scopedEnvironment({ [apiKeyEnv]: gemini ? "gemini-test-key" : "test" });
  try {
    const settings = testSettings({
        model: {
          adapter,
          apiKeyEnv,
          baseURL: new URL(gemini ? "/v1beta" : "/v1", server.url).href,
          model: modelName,
          reasoning_effort: gemini || adapter === "responses-sse" ? "high" : undefined,
          ...(gemini ? { streamIdleTimeoutMs: 60_000, temperature: 0 } : {}),
        },
      }),
      model = buildConfiguredAiModel(settings.model);
    return {
      model,
      requests,
      settings,
      predict: () =>
        generateText({
          ...structuredRequestOptions(settings.model),
          maxRetries: 0,
          model,
          output: Output.object({ schema: z.object({ reply: z.string() }) }),
          prompt: "Predict a reply",
        }),
      requestModel: (tools: ToolSet = {}, prompt = "Check request policy") =>
        streamAiModel({
          messages: [userMessage(prompt)],
          sessionId: "wire",
          settings,
          tools,
        }),
      [Symbol.asyncDispose]() {
        environment.dispose();
        return server.stop(true);
      },
    };
  } catch (error) {
    environment.dispose();
    void server.stop(true);
    throw error;
  }
}

export function expectCaptured(request: Promise<unknown>) {
  return rejects(request, { message: /request captured/u });
}
