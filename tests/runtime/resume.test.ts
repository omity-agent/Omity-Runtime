import { afterEach, expect, test } from "bun:test";

import { tool } from "@langchain/core/tools";
import { MockLanguageModelV4 } from "ai/test";
import { z } from "zod";

import { buildTimeline } from "../../src/app/timeline";
import { loadTranscript } from "../../src/app/transcript";
import { processInput } from "../../src/runtime/consumeInputs";
import type { HostContext } from "../../src/runtime/context";
import type { StreamEvent } from "../../src/types";
import { cleanupDatabaseDirs, required, workspace } from "../support/database";
import { agentFixture, textResponse, toolResponse } from "./support/agentFixture";
afterEach(cleanupDatabaseDirs);
test.each(["streamed", "complete"] as const)(
  "stepping resumes a batch with %s tool inputs",
  async (mode) => {
    const calls: string[] = [],
      delivered: StreamEvent[] = [],
      invoked = Promise.withResolvers<string>(),
      release = Promise.withResolvers<string>(),
      echo = tool(
        (_, config) => {
          const { id } = z.object({ id: z.string() }).parse(config.toolCall);
          calls.push(id);
          invoked.resolve(id);
          return release.promise;
        },
        { description: "echo", name: "echo", schema: z.object({}) },
      ),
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
    const { context, db } = fixture;
    db.resetSession("session", workspace);
    db.appendUser("session", "run tool");
    db.setControl("session", "step");
    db.observe({ stream: (_id, event) => delivered.push(event) });
    await processInput(stepContext(context), required(db.nextInput("session")));
    expect(db.nextInput("session")?.status).toBe("paused");
    expect(db.control("session")).toBe("pause");
    expect(model.doStreamCalls).toHaveLength(1);
    expect(calls).toEqual([]);
    db.setControl("session", "step");
    const toolStep = processInput(stepContext(context), required(db.nextInput("session")));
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
      cursor = db.eventCursor();
    } finally {
      release.resolve("echoed");
      await toolStep;
    }
    expect(db.nextInput("session")?.status).toBe("paused");
    expect(db.control("session")).toBe("pause");
    expect(model.doStreamCalls).toHaveLength(1);
    expect(calls).toEqual(["echo-call-1", "echo-call-2"]);
    expect(db.db.query("SELECT id FROM events WHERE kind <> 'user_appended'").all()).toEqual([]);
    const finished = delivered.filter((event) => event.kind === "tool_finished");
    expect(finished).toHaveLength(2);
    expect(finished.every((event) => event.id > cursor)).toBe(true);
    expect(db.eventCursor()).toBe(required(finished.at(-1)).id);
  },
);
function stepContext(ctx: HostContext) {
  const stopping = new AbortController(),
    { db, sessionId } = ctx;
  ctx.stopping = stopping.signal;
  ctx.observer = {
    changed: () => {
      if (db.nextInput(sessionId)?.status === "paused") {
        stopping.abort();
      }
    },
    token: () => {},
  };
  return ctx;
}
