import { afterEach, expect, test } from "bun:test";

import { MockLanguageModelV4 } from "ai/test";

import { buildTimeline } from "../../src/app/frontend/timeline";
import { loadTranscript } from "../../src/app/transcript";
import type { StreamEvent } from "../../src/domain/execution/streamEvent";
import { cleanupDatabaseDirs, required } from "../support/database";
import { agentFixture, emptyTool, textResponse, toolResponse } from "./support/agentFixture";
afterEach(cleanupDatabaseDirs);
test.each(["streamed", "complete"] as const)(
  "stepping resumes a batch with %s tool inputs",
  async (mode) => {
    const calls: string[] = [],
      delivered: StreamEvent[] = [],
      invoked = Promise.withResolvers<string>(),
      release = Promise.withResolvers<string>(),
      echo = emptyTool("echo", ({ callId }) => {
        calls.push(callId);
        invoked.resolve(callId);
        return release.promise;
      }),
      model = new MockLanguageModelV4({
        doStream: [
          toolResponse([
            {
              id: "echo-call-1",
              inputId: mode === "streamed" ? undefined : "temporary",
              name: "echo",
            },
            { id: "echo-call-2", inputId: mode === "streamed" ? undefined : null, name: "echo" },
          ]),
          textResponse("done"),
        ],
      });
    using fixture = agentFixture({ model, sessionId: "session", tools: [echo] });
    const { db } = fixture,
      step = () => fixture.runUntil(() => db.nextInput("session")?.status === "paused");
    db.transition("session", { kind: "pause", runId: fixture.start("run tool").runId });
    db.requestControl("session", "step");
    db.observe({ stream: (_id, event) => delivered.push(event) });
    await step();
    expect(db.nextInput("session")?.status).toBe("paused");
    expect(db.control("session")).toBe("pause");
    expect(model.doStreamCalls).toHaveLength(1);
    expect(calls).toEqual([]);
    db.requestControl("session", "step");
    const toolStep = step();
    let cursor: number;
    try {
      expect(await invoked.promise).toBe("echo-call-1");
      const snapshot = loadTranscript(db.db, "session");
      expect(
        buildTimeline(snapshot)
          .flatMap((m) => m.parts)
          .filter((p) => p.type === "tool"),
      ).toMatchObject(calls.map((id) => ({ call: { id, name: "echo" }, phase: "running" })));
      expect(snapshot.events.filter((e) => e.kind === "tool_started").map((e) => e.value)).toEqual(
        calls,
      );
      expect(calls).toEqual(["echo-call-1", "echo-call-2"]);
      cursor = db.transcriptRevision("session");
    } finally {
      release.resolve("echoed");
      await toolStep;
    }
    expect(db.nextInput("session")?.status).toBe("paused");
    expect(db.control("session")).toBe("pause");
    expect(model.doStreamCalls).toHaveLength(1);
    expect(calls).toEqual(["echo-call-1", "echo-call-2"]);
    expect(
      db.db.query("SELECT id FROM active_streams WHERE kind <> 'user_appended'").all(),
    ).toEqual([]);
    const finished = delivered.filter((event) => event.kind === "tool_finished");
    expect(finished).toHaveLength(2);
    expect(finished.every((event) => event.id > cursor)).toBe(true);
    expect(db.transcriptRevision("session")).toBeGreaterThan(required(finished.at(-1)).id);
    const persisted = db.db
      .query<{ event_json: string }, []>(
        "SELECT event_json FROM transcript_log WHERE json_extract(event_json,'$.kind') = 'tool_finished' ORDER BY revision",
      )
      .all();
    expect(persisted.map((row) => JSON.parse(row.event_json) as unknown)).toEqual(finished);
  },
);
