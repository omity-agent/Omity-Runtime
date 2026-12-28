import { expect, spyOn, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";

import { submissionForm } from "../../../src/contracts/composition/submission";
import { messageResponseSchema } from "../../../src/contracts/results";
import {
  transcriptBaseHeader,
  transcriptResponseSchema,
} from "../../../src/contracts/transcript/records";
import { containingItems, partialObject } from "../../support/asymmetric";
import { json, liveApplication } from "./liveApplication";
const requestBodyLimit = 4096;
test("HTTP session creation runs a model then preserves draft revisions and attachments until deletion", async () => {
  using cleanup = new DisposableStack();
  const warnings: unknown[] = [],
    previousLogger = globalThis.AI_SDK_LOG_WARNINGS;
  cleanup.defer(() => {
    globalThis.AI_SDK_LOG_WARNINGS = previousLogger;
  });
  globalThis.AI_SDK_LOG_WARNINGS = (event) => warnings.push(...event.warnings);
  await using app = liveApplication();
  const session = await app.createSession({ message: "first question" }),
    endpoint = `${app.url}/api/sessions/${session.id}`;
  await app.waitForRun(session.id);
  expect(app.requests).toHaveLength(1);
  expect(warnings).toEqual([]);
  const snapshot = await readTranscript(),
    base = snapshot.transcriptRevision;
  expect(snapshot).toMatchObject({
    messages: containingItems([partialObject({ content: "workflow answer", role: "assistant" })]),
  });
  const control = await fetch(`${endpoint}/control`, json({ control: "force_pause" }));
  expect(control.status).toBe(200);
  expect(await control.json()).toEqual({ control: "force_pause" });
  const draftUrl = `${endpoint}/composer-draft`,
    latest = { content: "newer draft", revision: 4 };
  for (const draft of [latest, { content: "stale beacon", revision: 3 }]) {
    expect((await fetch(draftUrl, json(draft))).status).toBe(200);
  }
  expect(await (await fetch(draftUrl)).json()).toMatchObject(latest);
  const attachment = { file: new File(["attachment content"], "notes.txt"), id: "a1b2c3d4" },
    sent = await app.sendMessage(session.id, "read {{file:a1b2c3d4:notes.txt}}", 3, "s1b2c3d4", [
      attachment,
    ]);
  expect(sent.status).toBe(200);
  const accepted = messageResponseSchema.parse(await sent.json()),
    path = accepted.content.slice("read ".length);
  expect(readFileSync(path, "utf8")).toBe("attachment content");
  const queued = { content: accepted.content, id: accepted.inputId, status: "paused" };
  expect(await (await fetch(draftUrl)).json()).toMatchObject(latest);
  expect(await readTranscript(base)).toMatchObject({
    control: "pause",
    messageOffset: null,
    messages: [],
    queue: containingItems([partialObject(queued)]),
  });
  const invalid = await app.sendMessage(
    session.id,
    "read {{file:e5f6g7h8:missing.txt}}",
    4,
    "t1b2c3d4",
  );
  expect(invalid.status).toBe(400);
  expect(app.requests).toHaveLength(1);
  using updates = spyOn(app.controller.events, "notifySession");
  const step = await fetch(`${endpoint}/control`, json({ control: "step" }));
  expect(step.status).toBe(200);
  await app.waitForRun(session.id);
  expect(app.controller.transcript(session.id).control).toBe("pause");
  expect(await readTranscript(base)).toMatchObject({
    messageOffset: snapshot.messages.length,
    messages: [{ content: accepted.content }, { content: "workflow answer" }],
  });
  expect(updates.mock.calls.map(([info]) => info.status)).toContain("stepping");
  expect(app.controller.sessions()).toMatchObject([{ status: "paused", stepAvailable: false }]);
  const deleted = await fetch(endpoint, { method: "DELETE" }),
    deletedTranscript = await fetch(`${endpoint}/transcript`),
    sessions = await fetch(`${app.url}/api/sessions`);
  expect(deleted.status).toBe(200);
  expect(existsSync(path)).toBe(false);
  expect(deletedTranscript.status).toBe(404);
  expect(await sessions.json()).toEqual({ sessions: [] });
  async function readTranscript(revision?: number) {
    const headers = new Headers({ "accept-encoding": "gzip;q=0, deflate" });
    if (revision !== undefined) {
      headers.set(transcriptBaseHeader, revision.toString());
    }
    const response = await fetch(`${endpoint}/transcript`, { decompress: false, headers });
    expect(response.headers.get("content-encoding")).toBe("deflate");
    const decoded = new Response(response.body!.pipeThrough(new DecompressionStream("deflate")));
    return transcriptResponseSchema.parse(await decoded.json());
  }
}, 15_000);
test("HTTP validation rejects malformed or ambiguous submissions before session mutations", async () => {
  await using app = liveApplication({ requestBodyLimitBytes: requestBodyLimit });
  const draftEndpoint = `${app.url}/api/sessions/absent/composer-draft`,
    invalidJsonRequests = [
      { body: "{", headers: { "content-type": "application/json" } },
      { body: "null", headers: { "content-type": "application/json" } },
      { body: '{"content":"draft","revision":0}', headers: { "content-type": "application/json" } },
      { body: '{"content":"draft","revision":1}', headers: { "content-type": "text/plain" } },
    ];
  for (const init of invalidJsonRequests) {
    const response = await fetch(draftEndpoint, { ...init, method: "POST" });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "BAD_REQUEST" } });
  }
  for (const [type, status] of [
    ["application/json;broken", 400],
    ["application/json, text/plain", 400],
    ['application/vnd.example.v2+json; charset="utf-8"', 404],
  ] as const) {
    const response = await fetch(draftEndpoint, {
      ...json({ content: "draft", revision: 1 }),
      headers: { "content-type": type },
    });
    expect(response.status).toBe(status);
  }
  const oversized = await fetch(
    draftEndpoint,
    json({ content: "x".repeat(requestBodyLimit), revision: 1 }),
  );
  expect(oversized.status).toBe(413);
  const optionalBody = await fetch(`${app.url}/api/access/register/options`, {
    body: "{}",
    headers: { "content-type": "text/plain" },
    method: "POST",
  });
  expect(optionalBody.status).toBe(400);
  for (const query of ["profile=first&profile=second", "profile=..%2Foutside"]) {
    const response = await fetch(`${app.url}/api/session-options?${query}`);
    expect(response.status).toBe(400);
  }
  const submission = { history: [], message: "do not start", workspace: app.root },
    form = () => submissionForm(submission, []),
    malformed = form(),
    duplicate = form(),
    invalidFile = form(),
    duplicateFile = form();
  malformed.set("submission", "{");
  duplicate.append("submission", JSON.stringify(submission));
  invalidFile.append("file:invalid", new File(["data"], "notes.txt"));
  for (const text of ["first", "second"]) {
    duplicateFile.append("file:a1b2c3d4", new File([text], "notes.txt"));
  }
  const invalidForms = [new FormData(), malformed, duplicate, invalidFile, duplicateFile];
  for (const body of invalidForms) {
    const response = await fetch(`${app.url}/api/sessions`, { body, method: "POST" });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "BAD_REQUEST" } });
  }
  expect(app.controller.sessions()).toEqual([]);
  expect(app.requests).toEqual([]);
});
test.each(["buffered", "streamed"])(
  "HTTP rejects oversized %s bodies without breaking subsequent requests",
  async (mode) => {
    await using app = liveApplication({ requestBodyLimitBytes: requestBodyLimit });
    for (const size of [requestBodyLimit + 1, requestBodyLimit * 4, requestBodyLimit * 16]) {
      const payload = new Uint8Array(size),
        body = mode === "buffered" ? payload : new Blob([payload]).stream(),
        rejected = await fetch(`${app.url}/api/sessions/absent/composer-draft`, {
          body,
          headers: { "content-type": "application/json" },
          method: "POST",
        });
      expect(rejected.status).toBe(413);
      expect(await rejected.json()).toMatchObject({ error: { code: "PAYLOAD_TOO_LARGE" } });
      const subsequent = await fetch(`${app.url}/api/sessions`);
      expect(subsequent.status).toBe(200);
      expect(await subsequent.json()).toEqual({ sessions: [] });
    }
  },
);
