import { expect, test } from "bun:test";
import { join } from "node:path";

import { nextWireEvent, readEventWire } from "../frontend/events/wireReader";
import { json, liveApplication } from "./liveApplication";
test("HTTP shutdown closes pending reads from an active event stream", async () => {
  let disconnected: Promise<PromiseSettledResult<{ done?: boolean }>[]>;
  {
    await using app = liveApplication();
    const response = await fetch(`${app.url}/api/events/state`),
      reader = response.body!.getReader(),
      initial = await reader.read();
    expect(response.status).toBe(200);
    expect(new TextDecoder().decode(initial.value)).toContain("event: restore");
    disconnected = Promise.allSettled([reader.read()]);
  }
  const [outcome] = await disconnected;
  expect(
    outcome?.status === "rejected" || (outcome?.status === "fulfilled" && outcome.value.done),
  ).toBe(true);
});

test("content SSE replays missed deltas before resuming the live session", async () => {
  const ready = Promise.withResolvers<void>(),
    finish = Promise.withResolvers<void>();
  await using app = liveApplication({
    beforeReply: () => {
      ready.resolve();
      return finish.promise;
    },
  });
  try {
    const { id } = await app.createSession();
    await ready.promise;
    const { queue, transcriptRevision } = app.controller.transcript(id),
      append = (value: string) =>
        app.controller.database.appendStream(id, {
          inputId: queue[0]!.id,
          kind: "assistant_text_delta",
          messageId: "stream",
          partId: "text",
          value,
        }),
      missed = append("first");
    await using wire = readEventWire(
      await fetch(`${app.url}/api/sessions/${id}/events/content`, {
        headers: { "Last-Event-ID": transcriptRevision.toString() },
      }),
    );
    expect(JSON.parse((await nextWireEvent(wire)).data) as unknown).toEqual(missed);
    expect((await nextWireEvent(wire)).type).toBe("sync");
    const live = append("second");
    expect(JSON.parse((await nextWireEvent(wire)).data) as unknown).toEqual(live);
  } finally {
    finish.resolve();
  }
});

test("file links reflect the current session workspace without revising the transcript", async () => {
  await using app = liveApplication();
  const name = "lib/notes.ts",
    text = "前言\r\n" + name,
    { id } = await app.createSession({ message: text }),
    endpoint = `${app.url}/api/sessions/${id}/file-links/probe`,
    probe = async (): Promise<unknown> => (await fetch(endpoint, json({ text }))).json();
  await app.waitForRun(id);
  const revision = app.controller.transcript(id).transcriptRevision;
  expect(await probe()).toEqual([]);
  const path = join(app.root, name);
  await Bun.write(path, "export {};");
  expect(await probe()).toMatchObject([
    { kind: "file", path, position: { start: text.indexOf(name), end: text.length } },
  ]);
  expect(app.controller.transcript(id).transcriptRevision).toBe(revision);
  expect((await fetch(endpoint, json({ text, workspace: app.root }))).status).toBe(400);
});
