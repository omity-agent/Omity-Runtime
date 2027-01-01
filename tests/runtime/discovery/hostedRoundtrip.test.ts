import { afterEach, expect, test } from "bun:test";

import { modelTokenUsage } from "../../../src/app/transcript";
import { localCalls, toolMessage, userMessage } from "../../../src/domain/conversation/messages";
import { toModelMessages } from "../../../src/infrastructure/model/messages/encode";
import { streamAiModel } from "../../../src/infrastructure/model/request";
import { aiModelTools } from "../../../src/infrastructure/model/tools";
import { anyValue, containingItems, partialObject } from "../../support/asymmetric";
import { cleanupDatabaseDirs, makeDb, required, workspace } from "../../support/database";
import { expectCaptured } from "../support/modelEndpoint";
import {
  deferredDefinition,
  messagesSearchEvents,
  responsesSearchEvents,
  wireModel,
} from "./wireFixtures";
afterEach(cleanupDatabaseDirs);
test.each(["responses", "messages"] as const)(
  "%s streams hosted discovery and replays it after persistence without local search execution",
  async (api) => {
    await using wire = wireModel(
      api,
      api === "responses" ? responsesSearchEvents() : messagesSearchEvents(),
    );
    using db = makeDb();
    const { model } = wire,
      tools = aiModelTools([deferredDefinition], api),
      options = { model, sessionId: "discovery", settings: wire.settings, tools },
      user = userMessage("Find a file"),
      response = await streamAiModel({ ...options, messages: [user] });
    expect(localCalls(response)).toMatchObject([
      { input: { query: "file" }, toolCallId: "call-1", toolName: "find_file" },
    ]);
    expect(localCalls(response)).toHaveLength(1);
    db.createSession("discovery", workspace);
    db.syncHistory("discovery", [user, response]);
    const restored = required(db.history("discovery").at(-1));
    expect(required(modelTokenUsage(restored)).cacheReadTokens).toBeUndefined();
    expect(toModelMessages([restored], api)).toEqual(toModelMessages([response], api));
    const image = {
        mimeType: "image/png",
        src: "data:image/png;base64,aGVsbG8=",
        type: "image" as const,
      },
      tool = toolMessage("call-1", "find_file", [image]);
    await expectCaptured(streamAiModel({ ...options, messages: [user, restored, tool] }));
    const requests = wire.requests.map(({ body }) => body);
    expect(requests).toHaveLength(2);
    if (api === "responses") {
      for (const request of requests) {
        expect(request).not.toHaveProperty("instructions");
        expect(request["input"]).toHaveProperty("0", { content: "test", role: "developer" });
      }
      expect(requests[0]?.["tools"]).toEqual(
        containingItems([
          partialObject({ defer_loading: true, name: "find_file", type: "function" }),
          { execution: "server", type: "tool_search" },
        ]),
      );
      expect(requests[1]?.["input"]).toEqual(
        containingItems([
          partialObject({
            arguments: { paths: ["find_file"] },
            execution: "server",
            type: "tool_search_call",
          }),
          partialObject({
            execution: "server",
            tools: anyValue(Array),
            type: "tool_search_output",
          }),
          partialObject({
            call_id: "call-1",
            output: [{ detail: "original", image_url: image.src, type: "input_image" }],
            type: "function_call_output",
          }),
        ]),
      );
    } else {
      expect(requests[0]).toMatchObject({
        system: [{ text: "test", type: "text" }],
        tools: [
          { defer_loading: true, name: "find_file" },
          { name: "tool_search_tool_regex", type: "tool_search_tool_regex_20251119" },
        ],
      });
      expect(requests[1]?.["messages"]).toEqual(
        containingItems([
          partialObject({
            content: [
              partialObject({
                id: "search-1",
                input: { pattern: "file" },
                type: "server_tool_use",
              }),
              partialObject({
                content: {
                  tool_references: [{ tool_name: "find_file", type: "tool_reference" }],
                  type: "tool_search_tool_search_result",
                },
                tool_use_id: "search-1",
                type: "tool_search_tool_result",
              }),
              partialObject({ id: "call-1", type: "tool_use" }),
            ],
            role: "assistant",
          }),
        ]),
      );
    }
  },
);
test("Messages adapter retains a hosted search pause without inventing a local tool call", async () => {
  await using wire = wireModel("messages", messagesSearchEvents(true));
  const { model } = wire,
    response = await streamAiModel({
      messages: [userMessage("Find a file")],
      model,
      sessionId: "paused-search",
      settings: wire.settings,
      tools: aiModelTools([deferredDefinition], "messages"),
    });
  expect(localCalls(response)).toEqual([]);
  expect(response.rawFinishReason).toBe("pause_turn");
  expect(response.content).toHaveLength(2);
});
