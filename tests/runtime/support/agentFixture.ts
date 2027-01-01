import { expect } from "bun:test";

import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { z } from "zod";

import { ToolExecutions } from "../../../src/agent/cancellations";
import { createAgent } from "../../../src/app/hosts/createAgent";
import { createShortId } from "../../../src/domain/session/shortId";
import type { HookRule } from "../../../src/domain/settings/hookPolicy";
import { defineTool, type RuntimeTool, type ToolContext } from "../../../src/domain/tools/contract";
import { Logger } from "../../../src/infrastructure/logging/logger";
import { processInput } from "../../../src/runtime/consumeInputs";
import type { HostContext } from "../../../src/runtime/context";
import { HostNotifications } from "../../../src/runtime/execution/notifications";
import { testSettings } from "../../support/configuration";
import { makeDb, required, workspace } from "../../support/database";
export function agentFixture({
  db: existingDatabase,
  freeformToolParameters = new Map<string, string>(),
  hooks: rules = [],
  model = new MockLanguageModelV4({ doStream: textResponse() }),
  sessionId = "target",
  tools = [],
}: {
  db?: ReturnType<typeof makeDb>;
  freeformToolParameters?: ReadonlyMap<string, string>;
  hooks?: HookRule[];
  model?: MockLanguageModelV4;
  sessionId?: string;
  tools?: RuntimeTool[];
} = {}) {
  const db = existingDatabase ?? makeDb(),
    settings = testSettings({
      hooks: rules,
      model: freeformToolParameters.size > 0 ? { adapter: "responses-sse" } : undefined,
    }),
    logger = new Logger("error", true),
    executions = new ToolExecutions({
      cancellationRequested: (callId) => db.toolCancellation(sessionId, callId),
    }),
    agent = createAgent({
      cwd: workspace,
      freeformToolParameters,
      logger,
      model,
      sessionId,
      settings,
      tempKey: createShortId(),
      toolExecutions: executions,
      tools,
    }),
    context: HostContext = {
      agent,
      controller: new AbortController(),
      db,
      logger,
      notifications: new HostNotifications(),
      sessionId,
      settings,
    },
    next = () => required(db.nextInput(sessionId));
  function run() {
    return processInput(context, next());
  }
  return {
    start(...texts: string[]) {
      db.resetSession(sessionId, workspace);
      for (const text of texts) {
        db.appendUser(sessionId, text);
      }
      return next();
    },
    run,
    resume() {
      db.requestControl(sessionId, "running");
      return run();
    },
    async runUntil(done: () => boolean) {
      const stopping = new AbortController();
      context.stopping = stopping.signal;
      using subscriptions = new DisposableStack();
      subscriptions.use(
        db.observe({
          checkpoint: () => {
            if (done()) {
              stopping.abort();
            }
          },
        }),
      );
      await run();
    },
    expectUserTurn(texts: string[]) {
      expect(model.doStreamCalls).toHaveLength(1);
      const prompt = model.doStreamCalls[0]!.prompt.filter((m) => m.role === "user");
      expect(prompt).toMatchObject(
        texts.map((text) => ({ content: [{ text, type: "text" }], role: "user" })),
      );
      expect(
        db
          .history(sessionId)
          .filter((m) => m.role === "user")
          .map((m) => m.content),
      ).toEqual(texts);
      expect(db.nextInput(sessionId)).toBeNull();
    },
    context,
    db,
    executions,
    model,
    [Symbol.dispose]() {
      executions.close();
      if (!existingDatabase) {
        db.close();
      }
    },
  };
}
const usage = {
  inputTokens: { cacheRead: 0, cacheWrite: 0, noCache: 1, total: 1 },
  outputTokens: { reasoning: 0, text: 1, total: 1 },
};
function finish(unified: "stop" | "tool-calls") {
  return { finishReason: { raw: undefined, unified }, type: "finish" as const, usage };
}
export function emptyTool(name: string, execute: (ctx: ToolContext) => string | Promise<string>) {
  return defineTool((_, ctx) => execute(ctx), { description: name, name, schema: z.object({}) });
}
export function beforeHook(target: string, tool: string, runLimit = -1): HookRule {
  return {
    id: `prepare-${target}`,
    input: {},
    mode: "silent",
    runLimit,
    target,
    tool,
    when: "before",
  };
}
export function textResponse(text = "continued") {
  return {
    stream: simulateReadableStream({
      chunks: [
        { id: "answer", type: "text-start" as const },
        { delta: text, id: "answer", type: "text-delta" as const },
        { id: "answer", type: "text-end" as const },
        finish("stop"),
      ],
    }),
  };
}
export function toolResponse(
  calls: { id: string; name: string; inputId?: string | null }[] = [
    { id: "echo-call", name: "echo" },
  ],
  reasoning?: string,
) {
  return {
    stream: simulateReadableStream({
      chunks: [
        ...(reasoning === undefined
          ? []
          : [
              { id: "0", type: "reasoning-start" as const },
              { delta: reasoning, id: "0", type: "reasoning-delta" as const },
              { id: "0", type: "reasoning-end" as const },
            ]),
        ...calls.flatMap(({ id, name, inputId = id }) => [
          ...(inputId
            ? [
                { id: inputId, toolName: name, type: "tool-input-start" as const },
                { delta: "{}", id: inputId, type: "tool-input-delta" as const },
                { id: inputId, type: "tool-input-end" as const },
              ]
            : []),
          { input: "{}", toolCallId: id, toolName: name, type: "tool-call" as const },
        ]),
        finish("tool-calls"),
      ],
    }),
  };
}
