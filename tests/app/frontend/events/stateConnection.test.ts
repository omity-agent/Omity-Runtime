import { afterEach, beforeAll, expect, mock, spyOn, test } from "bun:test";

import { MockLanguageModelV4 } from "ai/test";
import { Hono } from "hono";

import { AppEvents } from "../../../../src/app/events";
import type { SessionFailure, SessionInfo } from "../../../../src/app/events/contracts";
import { i18nReady } from "../../../../src/app/frontend/i18n";
import { subscribeStateEvents } from "../../../../src/app/frontend/services/events/reception";
import { processInput } from "../../../../src/runtime/consumeInputs";
import { setRunStatus } from "../../../../src/runtime/run";
import { agentFixture } from "../../../runtime/support/agentFixture";
import { cleanupDatabaseDirs, required, workspace } from "../../../support/database";
import { nextStateEvent, readStateWire } from "./wireReader";
const failure = {
    details: { requestBodyValues: { input: "stored history" } },
    message: "failed",
    name: "Error",
  },
  storedFailure: SessionInfo = {
    createdAt: 1,
    error: { ...failure, cause: failure },
    id: "stored",
    status: "error",
    stepAvailable: true,
    title: "Stored failure",
    updatedAt: 1,
    workspace,
  };
beforeAll(async () => {
  await i18nReady;
});
afterEach(cleanupDatabaseDirs);
test("a persisted run failure emits an occurrence independently of subsequent state changes", async () => {
  const fatal = new Error("fatal model failure"),
    model = new MockLanguageModelV4({
      doStream: () => Promise.reject(fatal),
    });
  using fixture = agentFixture({ model });
  const { context, db } = fixture,
    failures: SessionFailure[] = [];
  context.settings.model.maxConcurrentRequests = 1;
  context.observer = {
    failure: (sessionId, error) => failures.push({ error, sessionId }),
  };
  db.resetSession("target", workspace);
  db.appendUser("target", "hello");
  const input = required(db.nextInput("target"));
  await processInput(context, input);
  expect(db.nextInput("target")?.status).toBe("paused");
  expect(failures).toMatchObject([
    { error: { message: "fatal model failure", name: "Error" }, sessionId: "target" },
  ]);
  setRunStatus(
    context,
    { id: input.runId, items: [input], threadId: input.runId.toString() },
    "paused",
    required(failures[0]).error,
  );
  expect(failures).toHaveLength(1);
  db.setControl("target", "running");
  await processInput(context, required(db.nextInput("target")));
  expect(failures).toHaveLength(2);
  expect(failures[1]).toEqual(failures[0]);
});
test("state restores on first connection and only syncs on reconnect, independently of failures", async () => {
  const events = new AppEvents(),
    snapshot = [storedFailure],
    app = new Hono().get("/events", (c) => events.streamState(c, () => snapshot)),
    source = Object.assign(new EventTarget(), { close: mock(() => {}) }),
    handlers = { deleted: mock(() => {}), session: mock(() => {}), sessions: mock(() => {}) },
    close = subscribeStateEvents(source, handlers);
  using info = spyOn(console, "info").mockReturnValue(),
    error = spyOn(console, "error").mockReturnValue();
  try {
    await using wire = readStateWire(await app.request("/events"));
    const restored = await nextStateEvent(wire);
    expect(restored.type).toBe("restore");
    source.dispatchEvent(restored);
    expect(info.mock.calls[0]?.[1]).toMatchObject({ error: { causes: [failure] } });
    expect(handlers.sessions).toHaveBeenCalledWith({
      sessions: snapshot,
      stateId: restored.lastEventId,
    });
    events.notifySession({ ...storedFailure, title: "Updated title" });
    source.dispatchEvent(await nextStateEvent(wire));
    expect(handlers.session).toHaveBeenCalledTimes(1);
    expect(error).not.toHaveBeenCalled();
    for (let occurrence = 0; occurrence < 2; occurrence += 1) {
      events.notifyFailure({ error: required(storedFailure.error), sessionId: storedFailure.id });
      source.dispatchEvent(await nextStateEvent(wire));
    }
    expect(error).toHaveBeenCalledTimes(2);
    expect(error.mock.calls[0]).toEqual(error.mock.calls[1]);
    const headers = { "Last-Event-ID": events.stateId };
    await using reconnected = readStateWire(await app.request("/events", { headers }));
    const sync = await nextStateEvent(reconnected);
    expect(sync.type).toBe("sessions");
    source.dispatchEvent(sync);
    expect(handlers.sessions).toHaveBeenLastCalledWith({
      sessions: snapshot,
      stateId: sync.lastEventId,
    });
    expect(info).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledTimes(2);
    await using fresh = readStateWire(await app.request("/events"));
    expect((await nextStateEvent(fresh)).type).toBe("restore");
  } finally {
    close();
    expect(source.close).toHaveBeenCalledTimes(1);
  }
});
