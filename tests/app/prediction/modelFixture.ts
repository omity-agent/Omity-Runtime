import { randomUUID } from "node:crypto";

import { z } from "zod";

import { PredictionService } from "../../../src/app/prediction/service";
import {
  assistantMessage,
  toolMessage,
  userMessage,
} from "../../../src/domain/conversation/messages";
import { sessionPaths } from "../../../src/infrastructure/configuration/sessionPaths";
import { AgentDatabase } from "../../../src/infrastructure/database/agentDatabase";
import { removeDatabaseDirectory } from "../../../src/infrastructure/database/sqlite/connection";
import { createTestDirectory } from "../../support/artifacts";
import { testSettings } from "../../support/configuration";
import { scopedEnvironment } from "../../support/scopedEnvironment";
export async function createPredictionFixture(outputCount = 2) {
  await using cleanup = new AsyncDisposableStack();
  const home = createTestDirectory("forecast-home");
  cleanup.defer(() => removeDatabaseDirectory(home));
  const requests: Record<string, unknown>[] = [],
    connections: { authorization: string | null; url: string }[] = [],
    replies = Array.from(
      { length: outputCount },
      (_, index) => `候选输入 ${(index + 1).toString()}`,
    ),
    apiKeyEnv = `PREDICTION_${randomUUID()}`,
    sessionId = randomUUID();
  cleanup.use(scopedEnvironment({ OMITY_HOME: home, [apiKeyEnv]: "local-test" }));
  const paths = sessionPaths(sessionId),
    database = cleanup.use(new AgentDatabase(paths.dbPath));
  let respond = () => Promise.resolve(Response.json(completion(replies)));
  const server = Bun.serve({
      fetch: async (request) => {
        connections.push({
          authorization: request.headers.get("authorization"),
          url: request.url,
        });
        requests.push(z.record(z.string(), z.unknown()).parse(await request.json()));
        return respond();
      },
      hostname: "127.0.0.1",
      port: 0,
    }),
    settings = testSettings();
  cleanup.defer(() => server.stop(true));
  settings.prediction = {
    enabled: true,
    maxUserMessageTokens: 200,
    model: {
      ...settings.model,
      adapter: "completions",
      apiKeyEnv,
      baseURL: new URL("/v1", server.url).href,
    },
    outputCount,
    refreshIntervalHours: 1,
    sampleContextTokens: 1,
    sampleCount: 1,
    task: "预测用户下一条输入",
  };
  database.createSession(sessionId, process.cwd());
  await database.syncHistory(sessionId, [
    userMessage("请分析这段代码并给出详细设计", "first-user"),
    assistantMessage("历史回复 <sample>", "sample-assistant"),
    userMessage("请继续实现 <latest-user>", "sample-user"),
    assistantMessage(
      [
        { text: "准备执行", type: "text" },
        { input: {}, toolCallId: "work-call", toolName: "work", type: "tool-call" },
      ],
      "working-assistant",
    ),
    toolMessage("work-call", "work", "执行结果", "success", "work-result"),
    assistantMessage("当前回复 <current>", "current-assistant"),
  ]);
  const service = new PredictionService(database.db, () => settings.prediction);
  cleanup.defer(() => service.close());
  const resources = cleanup.move();
  return {
    connections,
    database,
    home,
    paths,
    replies,
    requests,
    get: () => service.get(sessionId),
    async blockRequest() {
      const started = Promise.withResolvers<void>(),
        blocked = Promise.withResolvers<Response>();
      respond = () => {
        started.resolve();
        return blocked.promise;
      };
      const pending = service.get(sessionId),
        release = () => blocked.resolve(Response.json(completion(replies)));
      await started.promise;
      return {
        pending,
        release,
        async [Symbol.asyncDispose]() {
          release();
          await pending;
        },
      };
    },
    appendTurn: () =>
      database.syncHistory(sessionId, [
        ...database.history(sessionId),
        userMessage("新问题"),
        assistantMessage("新回复"),
      ]),
    persisted: () => database.db.query("SELECT 1 FROM input_predictions LIMIT 1").get(),
    replyWith(candidates: readonly string[] = replies) {
      respond = () => Promise.resolve(Response.json(completion(candidates)));
    },
    respondWith(response: () => Promise<Response>) {
      respond = response;
    },
    service,
    sessionId,
    settings,
    [Symbol.asyncDispose]: () => resources.disposeAsync(),
  };
}
export function completion(replies: readonly string[]) {
  const candidates = replies
      .map((reply, index) => [`candidate_${(index + 1).toString()}`, reply])
      .toReversed(),
    message = { content: JSON.stringify(Object.fromEntries(candidates)), role: "assistant" };
  return {
    choices: [{ finish_reason: "stop", index: 0, message }],
    created: 1,
    id: "prediction-completion",
    model: "test",
    object: "chat.completion",
    usage: { completion_tokens: 10, prompt_tokens: 20, total_tokens: 30 },
  };
}
