import { afterEach, expect, test } from "bun:test";

import { contentToText } from "../../src/domain/conversation/content";
import { acceptInputs } from "../../src/domain/execution/workflow/transitions";
import { cleanupDatabaseDirs, makeDb, required, runOf, workspace } from "../support/database";
afterEach(cleanupDatabaseDirs);
test("database rejects cross-session input ownership and simultaneous active runs", () => {
  using db = makeDb();
  db.createSession("first", workspace);
  db.createSession("second", workspace);
  const first = db.appendUser("first", "first"),
    second = db.appendUser("second", "second");
  expect(() =>
    db.db.run(
      "INSERT INTO inputs (session_id, run_id, ordinal, content) VALUES (?, ?, 1, 'invalid')",
      ["first", runOf(db, second)],
    ),
  ).toThrow("FOREIGN KEY");
  expect(() =>
    db.db.run("INSERT INTO runs (session_id, status) VALUES ('first', 'pending')"),
  ).toThrow("UNIQUE");
  expect(() =>
    db.db.run(
      `INSERT INTO messages (session_id, source_id, input_id, message_json, created_at)
       VALUES ('first', 'invalid', ?, '{"role":"user","content":"invalid"}', 0)`,
      [second],
    ),
  ).toThrow("FOREIGN KEY");
  expect(db.pendingInputs("first").map(({ id }) => id)).toEqual([first]);
  expect(db.db.query("PRAGMA foreign_key_check").all()).toEqual([]);
});
test("deleting a session cascades run progress without touching another session", () => {
  using db = makeDb();
  for (const sessionId of ["session_one", "sessionXone"]) {
    db.createSession(sessionId, workspace);
    db.appendUser(sessionId, "run");
    const item = required(db.nextInput(sessionId));
    db.transition(sessionId, { kind: "begin", runId: item.runId });
    db.checkpoint({ sessionId, runId: item.runId, version: 0 }, () =>
      acceptInputs(sessionId, [item]),
    );
  }
  const remainingRun = required(db.nextInput("sessionXone")).runId;
  db.deleteSession("session_one");
  for (const table of ["runs", "inputs", "messages", "run_progress"]) {
    expect(
      db.db.query<{ count: number }, []>(`SELECT count(*) AS count FROM ${table}`).get()?.count,
    ).toBe(1);
  }
  expect(db.readProgress(remainingRun)?.action).toMatchObject({
    kind: "hooks",
    plan: { kind: "agent", when: "before" },
  });
  expect(db.db.query("PRAGMA foreign_key_check").all()).toEqual([]);
});
test("completed runs release recovery state while preserving pending input and history", () => {
  using db = makeDb();
  db.createSession("session", workspace);
  const first = db.appendUser("session", "first"),
    item = required(db.nextInput("session"));
  db.transition("session", { kind: "begin", runId: item.runId });
  const { version } = db.checkpoint({ sessionId: "session", runId: item.runId, version: 0 }, () =>
    acceptInputs("session", [item]),
  );
  const pending = db.appendUser("session", "next"),
    later = db.appendUser("session", "later");

  const finish = (at: number) =>
    db.transition("session", { kind: "finish", runId: item.runId, version: at });
  expect(() => finish(version)).toThrow();
  const done = db.checkpoint({ sessionId: "session", runId: item.runId, version }, () => ({
    next: { kind: "done", reply: "ok" },
  }));
  expect(() => finish(version)).toThrow();
  finish(done.version);
  expect(db.readProgress(item.runId)).toBeUndefined();
  expect(db.history("session").map(({ content }) => contentToText(content))).toEqual(["first"]);
  expect(db.nextInput("session")).toMatchObject({
    content: "next",
    id: pending,
    status: "pending",
  });
  expect(runOf(db, pending)).not.toBe(runOf(db, first));
  expect(() => db.transition("session", { kind: "pause", runId: item.runId })).toThrow();
  expect(db.control("session")).toBe("running");
  expect(db.pendingInputs("session").map(({ id }) => id)).toEqual([pending, later]);
  expect(db.db.query("PRAGMA foreign_key_check").all()).toEqual([]);
});
