import { afterEach, expect, spyOn, test } from "bun:test";
import { rejects } from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { AppController } from "../../src/app/controller";
import { emptySessionDefinition } from "../../src/domain/session/snapshot";
import { settingsProfileNames } from "../../src/infrastructure/configuration/settings/context";
import { databasePath } from "../../src/infrastructure/configuration/storagePaths";
import { AgentDatabase } from "../../src/infrastructure/database/agentDatabase";
import { createTestDirectory } from "../support/artifacts";
import { containingText } from "../support/asymmetric";
import { writeTestConfiguration } from "../support/configuration";
import { required, runOf } from "../support/database";
import { scopedEnvironment } from "../support/scopedEnvironment";
let environment: DisposableStack;
const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { force: true, recursive: true });
  }
  environment.dispose();
});
test.each(["running", "pending"])("app startup pauses an orphaned %s run", async (initial) => {
  const fixture = interruptedSession(initial, initial === "running"),
    pending = fixture.db.appendUser(initial, "尚未消费的追加输入");
  fixture.db.close();
  const controller = new AppController(fixture.root, { settingsContext: fixture.context }),
    transcript = controller.transcript(initial),
    session = controller.bootstrap().sessions.find(({ id }) => id === initial);
  await controller.close();
  expect(session?.status).toBe("paused");
  expect(transcript.control).toBe("pause");
  expect(transcript.queue).toMatchObject([
    { id: fixture.inputId, status: "paused" },
    { id: pending, status: "pending" },
  ]);
});
test("app startup preserves the activity time of an already paused session", async () => {
  const fixture = interruptedSession("already-paused");
  fixture.db.transition("already-paused", {
    kind: "pause",
    runId: runOf(fixture.db, fixture.inputId),
  });
  fixture.db.db.run("UPDATE sessions SET updated_at = 1 WHERE id = 'already-paused'");
  fixture.db.db.run("UPDATE messages SET created_at = 1 WHERE session_id = 'already-paused'");
  const revision = fixture.db.transcriptRevision("already-paused");
  fixture.db.close();
  const controller = new AppController(fixture.root, { settingsContext: fixture.context });
  expect(controller.bootstrap().sessions.find(({ id }) => id === "already-paused")?.updatedAt).toBe(
    1,
  );
  expect(controller.transcript("already-paused").transcriptRevision).toBe(revision);
  await controller.close();
});
test("resume reloads the current MCP configuration", async () => {
  const fixture = interruptedSession("resume-failure");
  fixture.db.close();
  writeFileSync(join(fixture.profileDirectory, "toolbox.yaml"), "[]\n");
  const controller = new AppController(fixture.root, { settingsContext: fixture.context }),
    failures = spyOn(controller.events, "notifyFailure");
  try {
    await rejects(controller.control("resume-failure", "running"), { message: /MCP 配置/u });
    expect(failures).toHaveBeenCalledTimes(1);
    expect(failures.mock.calls[0]?.[0]).toMatchObject({
      error: { message: containingText("MCP 配置") },
      sessionId: "resume-failure",
    });
    await controller.close();
    expect(failures).toHaveBeenCalledTimes(1);
    const restored = new AppController(fixture.root, { settingsContext: fixture.context });
    try {
      expect(restored.sessions()[0]).toMatchObject({
        error: failures.mock.calls[0]![0].error,
        status: "error",
      });
    } finally {
      await restored.close();
    }
  } finally {
    await controller.close();
    failures.mockRestore();
  }
});
function interruptedSession(sessionId: string, consume = true) {
  const root = createTestDirectory("app-recovery");
  roots.push(root);
  environment = scopedEnvironment({ OMITY_HOME: root });
  const configuration = writeTestConfiguration(root),
    workspace = join(root, "workspace");
  mkdirSync(workspace);
  const db = new AgentDatabase(databasePath()),
    definition = emptySessionDefinition();
  definition.prefix.model = {
    adapter: "completions",
    baseURL: null,
    model: "test",
    reasoning_effort: "medium",
  };
  db.createSession(sessionId, workspace, settingsProfileNames(configuration.context), definition);
  const inputId = db.appendUser(sessionId, "运行中的输入");
  if (consume) {
    const item = required(db.nextInput(sessionId));
    db.transition(sessionId, { kind: "begin", runId: item.runId });
    db.consumeInput(sessionId, item);
  }
  return { ...configuration, db, inputId, root };
}
