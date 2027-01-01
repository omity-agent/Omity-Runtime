import { afterEach, expect, test } from "bun:test";

import { loadTranscript } from "../../src/app/transcript";
import { captureError } from "../../src/failures/details";
import { parseError, stringifyError } from "../../src/failures/persistence";
import { cleanupDatabaseDirs, makeDb, required, runOf, workspace } from "../support/database";
afterEach(cleanupDatabaseDirs);
test("recovery preserves pending work while normalizing an interrupted run", () => {
  using db = makeDb();
  db.resetSession("123", workspace);
  const running = db.appendUser("123", "运行中"),
    paused = db.appendUser("123", "已经暂停"),
    pending = db.appendUser("123", "仍在等待");
  db.consumeInput("123", required(db.nextInput("123")));
  db.consumeInput("123", required(db.pendingInputs("123")[0]));
  const runId = runOf(db, paused);
  db.transition("123", { kind: "pause", runId });
  db.requestControl("123", "step");
  db.transition("123", { kind: "begin", runId });
  db.recoverInterruptedRuns();
  expect(loadTranscript(db.db, "123").queue.map(({ id, status }) => ({ id, status }))).toEqual([
    { id: running, status: "paused" },
    { id: paused, status: "paused" },
    { id: pending, status: "pending" },
  ]);
  expect(db.control("123")).toBe("pause");
});
test("an issued step is idempotent before startup and cannot advance a running run", () => {
  using db = makeDb();
  db.createSession("target", workspace);
  const runId = runOf(db, db.appendUser("target", "work")),
    step = () => db.requestControl("target", "step");
  expect(step).toThrow();
  db.transition("target", { kind: "pause", runId });
  step();
  const revision = db.transcriptRevision("target");
  step();
  expect(db.transcriptRevision("target")).toBe(revision);
  db.transition("target", { kind: "begin", runId });
  expect(step).toThrow();
  db.requestControl("target", "running");
  expect(db.transition("target", { kind: "stepCompleted", runId })).toBe(false);
  expect(db.control("target")).toBe("running");
  expect(db.runStatus(runId)).toBe("running");
});
test("pause is atomic, preserves pending work and omitted errors", () => {
  using db = makeDb();
  db.resetSession("123", workspace);
  const root = db.appendUser("123", "第一条");
  db.appendUser("123", "第二条");
  const runId = runOf(db, root),
    appendedItem = required(db.pendingInputs("123")[1]);
  db.consumeInput("123", required(db.nextInput("123")));
  db.consumeInput("123", appendedItem);
  db.transition("123", { kind: "begin", runId });
  db.appendUser("123", "仍在等待");
  const oldError = captureError(
    new SuppressedError(new Error("清理错误"), new Error("执行错误"), "旧错误"),
  );
  db.db.run("UPDATE runs SET error_json = ? WHERE id = ?", [stringifyError(oldError), runId]);
  db.db.run(
    `CREATE TRIGGER fail_group_pause BEFORE UPDATE ON runs
     WHEN OLD.id = ${runId.toString()} AND NEW.status = 'paused'
     BEGIN SELECT RAISE(ABORT, 'injected failure'); END`,
  );
  expect(() => db.transition("123", { kind: "pause", runId })).toThrow("injected failure");
  expect(db.control("123")).toBe("running");
  expect(loadTranscript(db.db, "123").queue.map(({ status }) => status)).toEqual([
    "running",
    "running",
    "pending",
  ]);
  db.db.run("DROP TRIGGER fail_group_pause");
  expect(db.transition("123", { kind: "pause", runId })).toBe(true);
  expect(db.control("123")).toBe("pause");
  expect(loadTranscript(db.db, "123").queue.map(({ status }) => status)).toEqual([
    "paused",
    "paused",
    "pending",
  ]);
  const errors = db.db.query<{ error: string | null }, []>("SELECT error_json AS error FROM runs");
  expect(parseError(required(errors.get()?.error))).toMatchObject({
    details: {
      error: { message: "清理错误" },
      suppressed: { message: "执行错误" },
    },
    message: "旧错误",
  });
  const replacement = captureError(new Error("新错误"));
  expect(db.transition("123", { kind: "pause", runId, error: replacement })).toBe(true);
  expect(errors.all().map(({ error }) => parseError(required(error)).message)).toEqual(["新错误"]);
});
