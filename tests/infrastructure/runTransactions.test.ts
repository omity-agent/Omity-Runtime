import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";

import { loadTranscript, resumeTranscript } from "../../src/app/transcript";
import { assistantMessage } from "../../src/domain/conversation/messages";
import { runTransaction } from "../../src/infrastructure/database/sqlite/connection";
import {
  cleanupDatabaseDirs,
  makeDatabases,
  makeDb,
  required,
  workspace,
} from "../support/database";
afterEach(cleanupDatabaseDirs);
test("a failed progress insert rolls back queue delivery, history and events before notification", () => {
  using db = makeDb();
  db.createSession("target", workspace);
  db.appendUser("target", "hello");
  const item = required(db.nextInput("target")),
    revision = db.transcriptRevision("target"),
    events: number[] = [];
  db.observe({ stream: (_, event) => events.push(event.id) });
  db.db.run(
    "CREATE TRIGGER fail_progress BEFORE INSERT ON run_progress BEGIN SELECT RAISE(ABORT,'injected failure'); END",
  );
  expect(() =>
    db.consumeInputs("target", [item], { next: { kind: "model" }, runId: item.runId, version: 0 }),
  ).toThrow("injected failure");
  expect(db.pendingInputs("target")).toEqual([item]);
  expect(db.history("target")).toEqual([]);
  expect(db.transcriptRevision("target")).toBe(revision);
  expect(events).toEqual([]);
});
test("stale progress cannot publish messages over a competing commit", () => {
  const handles = makeDatabases(2);
  using db = required(handles[0]),
    other = required(handles[1]);
  db.createSession("target", workspace);
  db.appendUser("target", "hello");
  const item = required(db.nextInput("target")),
    { runId } = item;
  db.consumeInputs("target", [item], { next: { kind: "model" }, runId, version: 0 });
  const { version } = required(db.readProgress(runId));
  other.saveProgress("target", {
    next: { kind: "model", outputs: [{ output: "kept", structuredOutput: { value: 1 } }] },
    runId,
    version,
  });
  expect(() =>
    db.syncHistory("target", [...db.history("target"), assistantMessage("stale")], {
      next: { kind: "model" },
      position: 1,
      previous: [],
      runId,
      version,
    }),
  ).toThrow();
  expect(db.history("target").map((m) => m.content)).toEqual(["hello"]);
  const saved = required(db.readProgress(runId));
  saved.action.outputs?.pop();
  expect(db.readProgress(runId)?.action.outputs).toEqual([
    { output: "kept", structuredOutput: { value: 1 } },
  ]);
});
test("a rejected hook checkpoint does not consume the session quota", () => {
  using db = makeDb();
  db.createSession("target", workspace);
  db.appendUser("target", "hello");
  const { runId } = required(db.nextInput("target")),
    advance = (version: number) =>
      db.planHooks("target", runId, version, (quota) => ({
        next: quota.consume("before", 1)
          ? { kind: "model" }
          : { finalMessageId: "exhausted", kind: "done" },
      }));
  expect(() => advance(1)).toThrow();
  expect(db.readProgress(runId)).toBeUndefined();
  expect(advance(0).next.kind).toBe("model");
  expect(advance(1).next.kind).toBe("done");
});
test("sessions with missing workspaces replay their own deltas and rewrite only the changed suffix", () => {
  const handles = makeDatabases(2);
  using db = required(handles[0]),
    reader = required(handles[1]);
  const start = (id: string) => {
      db.createSession(id, join(workspace, crypto.randomUUID()));
      const inputId = db.appendUser(id, id);
      db.consumeInput(id, required(db.nextInput(id)));
      return inputId;
    },
    inputId = start("first"),
    base = db.transcriptRevision("first"),
    other = start("second"),
    delta = {
      kind: "assistant_text_delta",
      messageId: "message",
      partId: "text",
      value: "src/answer.ts\n",
    } as const,
    left = db.appendStream("first", { ...delta, inputId }),
    right = db.appendStream("second", { ...delta, inputId: other });
  expect(left.id).toBe(base + 1);
  expect(right.id).toBe(left.id);
  expect(resumeTranscript(reader.db, "first", base).deltas).toEqual([left]);
  db.syncHistory("first", [...db.history("first"), assistantMessage("answer")]);
  db.requestControl("first", "pause");
  expect(resumeTranscript(reader.db, "first", base).deltas).toEqual([]);
  expect(loadTranscript(reader.db, "first", base)).toMatchObject({
    control: "pause",
    messageOffset: 1,
    messages: [{ content: "answer" }],
  });
  expect(resumeTranscript(reader.db, "second", base).deltas).toEqual([right]);
  db.resetSession("first", workspace);
  expect(loadTranscript(reader.db, "first", base)).toMatchObject({
    messageOffset: 0,
    messages: [],
  });
});
test("nested changes publish only after the outer transaction commits", () => {
  using db = makeDb();
  db.createSession("target", workspace);
  const revisions: number[] = [];
  db.observe({ checkpoint: (_, revision) => revisions.push(revision) });
  runTransaction(db.db, () => {
    db.requestControl("target", "pause");
    expect(() =>
      runTransaction(db.db, () => {
        db.requestControl("target", "running");
        throw new Error("rollback");
      }),
    ).toThrow("rollback");
    expect(revisions).toEqual([]);
  });
  expect(revisions).toEqual([db.transcriptRevision("target")]);
  expect(db.control("target")).toBe("pause");
});
