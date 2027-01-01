import { afterEach, expect, test } from "bun:test";
import { rejects } from "node:assert/strict";

import { MockLanguageModelV4 } from "ai/test";

import { forkConversation, prepareBranch } from "../../src/app/runtime/sessions/branch";
import { assistantMessage } from "../../src/domain/conversation/messages";
import {
  emptySessionDefinition,
  refreshSessionDefinition,
  restoreSessionOverrides,
} from "../../src/domain/session/snapshot";
import { transcriptMessageRows } from "../../src/infrastructure/database/projections/transcriptRows";
import {
  readComposerDraftRecord,
  writeComposerDraftRecord,
} from "../../src/infrastructure/database/records/session/composerDrafts";
import { readDefinitionRecord } from "../../src/infrastructure/database/records/session/metadata";
import { runTransaction } from "../../src/infrastructure/database/sqlite/connection";
import { streamAiModel } from "../../src/infrastructure/model/request";
import { cleanupDatabaseDirs, makeDb, required, workspace } from "../support/database";
import {
  agentFixture,
  beforeHook,
  emptyTool,
  textResponse,
  toolResponse,
} from "./support/agentFixture";
import { modelEndpoint } from "./support/modelEndpoint";
afterEach(cleanupDatabaseDirs);
test.each(["", "unsent draft"])(
  "fork continues without submitting the composer: %j",
  async (draft) => {
    using target = makeDb();
    prepareFork(target);
    writeComposerDraftRecord(target.db, "target", draft, 2);
    using fixture = agentFixture({ db: target });
    const before = target.history("target").filter((message) => message.role === "user");
    expect(target.nextInput("target")?.status).toBe("paused");
    await fixture.resume();
    expect(fixture.model.doStreamCalls).toHaveLength(1);
    expect(target.nextInput("target")).toBeNull();
    expect(target.history("target").filter((message) => message.role === "user")).toEqual(before);
    expect(readComposerDraftRecord(target.db, "target").content).toBe(draft);
    expect(target.history("target").at(-1)?.content).toMatchObject([
      { text: "continued", type: "text" },
    ]);
  },
);
test.each([0, 1, 3])("fork by input after %i messages have been consumed", async (count) => {
  using db = makeDb();
  using source = agentFixture({ db, sessionId: "source" });
  source.start("first", "prior", "selected", "later");
  const inputs = db.pendingInputs("source"),
    point = { inputId: required(inputs[2]).id, side: "before" as const };
  for (const input of inputs.slice(0, count)) db.consumeInput("source", input);
  db.requestControl("source", "pause");
  const remaining = db.pendingInputs("source");
  runTransaction(db.db, () =>
    forkConversation(db.db, prepareBranch(db.db, "source", "target", point)),
  );
  expect(db.pendingInputs("source")).toEqual(remaining);
  expect(readComposerDraftRecord(db.db, "target").content).toBe("selected");
  using target = agentFixture({ db });
  await target.resume();
  target.expectUserTurn(["first", "prior"]);
});
test.each(["before", "after"] as const)(
  "serial fork %s a tool keeps pending calls and hook budget",
  async (side) => {
    using db = makeDb();
    const calls: string[] = [],
      tools = [
        emptyTool("echo", ({ callId }) => {
          calls.push(callId);
          return callId;
        }),
        emptyTool("prepare", () => {
          calls.push("prepare");
          return "ready";
        }),
      ],
      hooks = [beforeHook("echo", "prepare", 2)],
      batch = toolResponse(["one", "two"].map((id) => ({ id, name: "echo" })));
    using source = agentFixture({
      db,
      sessionId: "source",
      tools,
      hooks,
      model: new MockLanguageModelV4({ doStream: [batch, textResponse()] }),
    });
    source.context.settings.toolExecution.parallel = false;
    source.start("work");
    await source.run();
    expect(calls).toEqual(["prepare", "one", "prepare", "two"]);
    calls.length = 0;
    const messageId = required(transcriptMessageRows(db.db, "source")[1]).id;
    runTransaction(db.db, () =>
      forkConversation(db.db, prepareBranch(db.db, "source", "target", { messageId, side })),
    );
    db.deleteSession("source");
    using fixture = agentFixture({ db, tools, hooks });
    await fixture.resume();
    expect(calls).toEqual(side === "before" ? ["one", "prepare", "two"] : ["prepare", "two"]);
    expect(fixture.model.doStreamCalls).toHaveLength(1);
    expect(db.nextInput("target")).toBeNull();
  },
);
test.each(["responses-sse", "codex"] as const)(
  "nested forks share cache routing over %s",
  async (adapter) => {
    using db = makeDb();
    await using endpoint = modelEndpoint("responses-sse", "test", []);
    const definition = refreshSessionDefinition(endpoint.settings, emptySessionDefinition());
    if (adapter === "codex") {
      definition.prefix.model = { adapter, model: "test" };
    }
    prepareFork(db, definition);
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
function prepareFork(db: ReturnType<typeof makeDb>, definition = emptySessionDefinition()) {
  db.resetSession("source", workspace, [], definition);
  db.appendUser("source", "first user");
  db.consumeInput("source", required(db.nextInput("source")));
  db.syncHistory("source", [...db.history("source"), assistantMessage("answer")]);
  branch(db, "source", "target");
}
function branch(db: ReturnType<typeof makeDb>, source: string, target: string) {
  db.appendUser(source, "deleted fork message");
  const messageId = db.consumeInput(source, required(db.pendingInputs(source)[0]));
  runTransaction(db.db, () =>
    forkConversation(db.db, prepareBranch(db.db, source, target, { messageId, side: "before" })),
  );
}
