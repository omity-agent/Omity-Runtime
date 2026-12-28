import { afterEach, expect, test } from "bun:test";
import { rejects } from "node:assert/strict";

import { assistantMessage } from "../../src/agent/messages/conversation";
import {
  readProgress,
  saveProgress,
} from "../../src/infrastructure/database/records/execution/runs/progress";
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
  expect(db.eventCursor()).toBe(0);
  expect(events).toEqual([]);
});

test("stale progress cannot publish messages over a competing commit", async () => {
  const handles = makeDatabases(2);
  using db = required(handles[0]),
    other = required(handles[1]);
  db.createSession("target", workspace);
  db.appendUser("target", "hello");
  const item = required(db.nextInput("target")),
    { runId } = item;
  db.consumeInputs("target", [item], { next: { kind: "model" }, runId, version: 0 });
  const { version } = required(readProgress(db.db, runId));
  saveProgress(other.db, "target", {
    next: { kind: "model", outputs: [{ output: "kept", structuredOutput: { value: 1 } }] },
    runId,
    version,
  });
  await rejects(
    db.syncHistory("target", [...db.history("target"), assistantMessage("stale")], {
      next: { kind: "model" },
      position: 1,
      previous: [],
      runId,
      version,
    }),
  );
  expect(db.history("target").map((m) => m.content)).toEqual(["hello"]);
  const saved = required(readProgress(db.db, runId));
  saved.action.outputs?.pop();
  expect(readProgress(db.db, runId)?.action.outputs).toEqual([
    { output: "kept", structuredOutput: { value: 1 } },
  ]);
});
