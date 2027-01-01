import { afterEach, expect, test } from "bun:test";

import { buildTimeline } from "../../../src/app/frontend/timeline";
import { loadTranscript } from "../../../src/app/transcript";
import { contentToText } from "../../../src/domain/conversation/content";
import { localCalls, toolMessage, userMessage } from "../../../src/domain/conversation/messages";
import { type ModelStreamEvent } from "../../../src/domain/execution/modelStream";
import { toModelMessages } from "../../../src/infrastructure/model/messages/encode";
import { streamAiModel } from "../../../src/infrastructure/model/request";
import { aiModelTools } from "../../../src/infrastructure/model/tools";
import { containingItems } from "../../support/asymmetric";
import { cleanupDatabaseDirs, makeDb, required, workspace } from "../../support/database";
import { echoDefinition, geminiApis, geminiWire } from "./endpointFixture";
import { replyStream, toolStream } from "./exchangeSamples";
afterEach(cleanupDatabaseDirs);
test.each([...geminiApis])(
  "%s streams reasoning and tools, persists signatures, and continues with multimodal results",
  async (api) => {
    await using wire = geminiWire(api, [toolStream(api), replyStream(api)]);
    using db = makeDb();
    const user = userMessage("Echo hello"),
      events: string[] = [],
      options = {
        sessionId: "gemini",
        settings: wire.settings,
        tools: aiModelTools([echoDefinition], api),
        write: ({ part }: ModelStreamEvent) => {
          events.push(part.type);
        },
      },
      response = await streamAiModel({ ...options, messages: [user] });
    expect(localCalls(response)).toMatchObject([
      { input: { text: "hello" }, toolCallId: "echo-call", toolName: "echo", type: "tool-call" },
    ]);
    expect(events).toEqual<unknown>(
      containingItems(["reasoning-delta", "tool-input-delta", "tool-call"]),
    );
    expect(response.usage).toMatchObject({
      cacheRead: 3,
      input: 10,
      output: 7,
    });
    db.createSession("gemini", workspace);
    const tool = toolMessage("echo-call", "echo", [
      { text: "hello", type: "text" },
      { mimeType: "image/png", src: "data:image/png;base64,aGVsbG8=", type: "image" },
      { text: "after", type: "text" },
    ]);
    db.syncHistory("gemini", [user, response, tool]);
    const history = db.history("gemini"),
      timeline = buildTimeline(loadTranscript(db.db, "gemini")),
      output = timeline.flatMap(({ parts }) => parts).find((part) => part.type === "tool")?.output,
      result = await streamAiModel({ ...options, messages: history });
    expect(output?.parts).toEqual<unknown>(tool.content);
    expect(toModelMessages(history, api)).toEqual(toModelMessages([user, response, tool], api));
    expect(contentToText(result.content)).toBe("Finished");
    expect(events).toContain("text-delta");
    const request = required(wire.requests[1]);
    expect(request.headers.get("x-goog-api-key")).toBe("gemini-test-key");
    expect(request.body).not.toHaveProperty("tool_choice");
    if (api === "interactions") {
      expect(request.path).toBe("/v1beta/interactions");
      expect(request.body).toMatchObject({
        generation_config: {
          thinking_level: "high",
          thinking_summaries: "auto",
          tool_choice: "validated",
        },
        input: containingItems([
          {
            signature: "reasoning-signature",
            summary: [{ text: "Need a tool", type: "text" }],
            type: "thought",
          },
          {
            arguments: { text: "hello" },
            id: "echo-call",
            name: "echo",
            signature: "tool-signature",
            type: "function_call",
          },
          {
            call_id: "echo-call",
            name: "echo",
            result: [
              { text: "hello", type: "text" },
              { data: "aGVsbG8=", mime_type: "image/png", resolution: "ultra_high", type: "image" },
              { text: "after", type: "text" },
            ],
            type: "function_result",
          },
        ]),
        store: false,
        system_instruction: "test",
      });
      expect(request.body).not.toHaveProperty("previous_interaction_id");
    } else {
      expect(request.path).toBe("/v1beta/models/gemini-3-flash-preview:streamGenerateContent");
      expect(request.body).toMatchObject({
        contents: containingItems([
          {
            parts: [
              { text: "Need a tool", thought: true, thoughtSignature: "reasoning-signature" },
              {
                functionCall: { args: { text: "hello" }, id: "echo-call", name: "echo" },
                thoughtSignature: "tool-signature",
              },
            ],
            role: "model",
          },
          {
            parts: [
              {
                functionResponse: {
                  id: "echo-call",
                  name: "echo",
                  parts: [
                    {
                      inlineData: { data: "aGVsbG8=", mimeType: "image/png" },
                      mediaResolution: { level: "MEDIA_RESOLUTION_ULTRA_HIGH" },
                    },
                  ],
                  response: { content: "hello\n[图片 1]\nafter", name: "echo" },
                },
              },
            ],
            role: "user",
          },
        ]),
        generationConfig: { thinkingConfig: { includeThoughts: true, thinkingLevel: "high" } },
        systemInstruction: { parts: [{ text: "test" }] },
        toolConfig: { functionCallingConfig: { mode: "VALIDATED" } },
      });
    }
  },
);
