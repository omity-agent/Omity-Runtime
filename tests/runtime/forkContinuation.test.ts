import { afterEach, expect, test } from "bun:test";
import { rejects } from "node:assert/strict";

import { z } from "zod";

import {
  type AssistantMessage,
  assistantMessage,
  toolMessage,
} from "../../src/agent/messages/conversation";
import { streamAiModel } from "../../src/agent/model/request";
import { forkConversation } from "../../src/app/runtime/sessions/branch";
import { transcriptMessageRows } from "../../src/infrastructure/database/projections/transcriptRows";
import {
  readComposerDraftRecord,
  writeComposerDraftRecord,
} from "../../src/infrastructure/database/records/session/composerDrafts";
import { readDefinitionRecord } from "../../src/infrastructure/database/records/session/metadata";
import {
  emptySessionDefinition,
  refreshSessionDefinition,
  restoreSessionOverrides,
} from "../../src/infrastructure/database/session/sessionDefinition";
import { runTransaction } from "../../src/infrastructure/database/sqlite/connection";
import { processInput } from "../../src/runtime/consumeInputs";
import { defineTool } from "../../src/runtime/tools/contract";
import { cleanupDatabaseDirs, makeDb, required, workspace } from "../support/database";
import { agentFixture } from "./support/agentFixture";
import { modelEndpoint } from "./support/modelEndpoint";
afterEach(cleanupDatabaseDirs);
test.each(["", "unsent draft"])(
  "fork continues without submitting the composer: %j",
  async (draft) => {
    using target = makeDb();
    await prepareFork(target, assistantMessage("previous answer"));
    writeComposerDraftRecord(target.db, "target", draft, 2);
    using fixture = agentFixture({ db: target });
    const before = target.history("target").filter((message) => message.role === "user");
    expect(target.nextInput("target")?.status).toBe("paused");
    target.setControl("target", "running");
    await processInput(fixture.context, required(target.nextInput("target")));
    expect(fixture.model.doStreamCalls).toHaveLength(1);
    expect(target.nextInput("target")).toBeNull();
    expect(target.history("target").filter((message) => message.role === "user")).toEqual(before);
    expect(readComposerDraftRecord(target.db, "target").content).toBe(draft);
    expect(target.history("target").at(-1)?.content).toMatchObject([
      { text: "continued", type: "text" },
    ]);
  },
);
test("fork resumes pending tools before requesting the model", async () => {
  using target = makeDb();
  let called = 0;
  const echo = defineTool(
    () => {
      called += 1;
      return "echoed";
    },
    {
      description: "echo",
      name: "echo",
      schema: z.object({}),
    },
  );
  target.resetSession("source", workspace, [], emptySessionDefinition());
  target.appendUser("source", "first user");
  target.consumeInput("source", required(target.nextInput("source")));
  await target.syncHistory("source", [
    ...target.history("source"),
    assistantMessage([{ input: {}, toolCallId: "echo-call", toolName: "echo", type: "tool-call" }]),
    toolMessage("echo-call", "echo", "original"),
  ]);
  branch(target, "source", "target", required(transcriptMessageRows(target.db, "source")[1]).id);
  expect(target.history("target").map((message) => message.role)).toEqual(["user", "assistant"]);
  using fixture = agentFixture({ db: target, tools: [echo] });
  target.setControl("target", "running");
  await processInput(fixture.context, required(target.nextInput("target")));
  expect(called).toBe(1);
  expect(target.nextInput("target")).toBeNull();
  expect(fixture.model.doStreamCalls).toHaveLength(1);
  expect(target.history("target").filter((message) => message.role === "tool")).toHaveLength(1);
});
test.each(["responses-sse", "codex"] as const)(
  "nested forks share cache routing over %s",
  async (adapter) => {
    using db = makeDb();
    await using endpoint = modelEndpoint("responses-sse", "test", []);
    const definition = refreshSessionDefinition(endpoint.settings, emptySessionDefinition());
    if (adapter === "codex") {
      definition.prefix.model = { adapter, model: "test" };
    }
    await prepareFork(db, assistantMessage("answer"), definition);
    branch(db, "target", "nested");
    for (const sessionId of ["source", "target", "nested"]) {
      const settings = restoreSessionOverrides(
        endpoint.settings,
        readDefinitionRecord(db.db, sessionId),
      );
      await rejects(
        streamAiModel({
          messages: db.history(sessionId),
          model: endpoint.model,
          sessionId,
          settings,
          tools: {},
        }),
      );
      const request = required(endpoint.requests.shift());
      expect(request.body["prompt_cache_key"]).toBe("source");
      if (adapter === "codex") {
        expect(request.headers.get("session-id")).toBe("source");
        expect(request.headers.get("thread-id")).toBe(sessionId);
      }
    }
  },
);
async function prepareFork(
  db: ReturnType<typeof makeDb>,
  response: AssistantMessage,
  definition = emptySessionDefinition(),
) {
  db.resetSession("source", workspace, [], definition);
  db.appendUser("source", "first user");
  db.consumeInput("source", required(db.nextInput("source")));
  await db.syncHistory("source", [...db.history("source"), response]);
  branch(db, "source", "target");
}
function branch(
  db: ReturnType<typeof makeDb>,
  sourceSessionId: string,
  targetSessionId: string,
  toolMessageId?: number,
) {
  if (toolMessageId === undefined) {
    db.appendUser(sourceSessionId, "deleted fork message");
  }
  const messageId =
    toolMessageId ??
    db.consumeInput(sourceSessionId, required(db.pendingInputs(sourceSessionId)[0]));
  runTransaction(db.db, () =>
    forkConversation(db.db, {
      point: { messageId, side: "before" },
      profiles: [],
      sourceSessionId,
      targetSessionId,
      workspace,
    }),
  );
}
