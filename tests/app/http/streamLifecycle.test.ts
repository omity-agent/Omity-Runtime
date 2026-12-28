import { expect, test } from "bun:test";

import { nextWireEvent, readEventWire } from "../frontend/events/wireReader";
import { liveApplication } from "./liveApplication";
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
          kind: "assistant_text_delta",
          messageId: "stream",
          partId: "text",
          inputId: queue[0]!.id,
          value,
        }),
      missed = await append("first");
    await using wire = readEventWire(
      await fetch(`${app.url}/api/sessions/${id}/events/content`, {
        headers: { "Last-Event-ID": transcriptRevision.toString() },
      }),
    );
    expect(JSON.parse((await nextWireEvent(wire)).data) as unknown).toEqual(missed);
    expect((await nextWireEvent(wire)).type).toBe("sync");
    const live = await append("second");
    expect(JSON.parse((await nextWireEvent(wire)).data) as unknown).toEqual(live);
  } finally {
    finish.resolve();
  }
});
