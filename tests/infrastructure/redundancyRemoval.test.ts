import { afterEach, expect, test } from "bun:test";

import { loadTranscript } from "../../src/app/transcript";
import { assistantMessage } from "../../src/domain/conversation/messages";
import { captureError } from "../../src/failures/details";
import {
  loadReasoningTranslations,
  storeReasoningTranslation,
} from "../../src/infrastructure/database/records/transcript/reasoningTranslations";
import { cleanupDatabaseDirs, makeDb, required, workspace } from "../support/database";
afterEach(cleanupDatabaseDirs);
test("persisted run failures deduplicate nested request input without dropping distinct details", () => {
  using db = makeDb();
  db.createSession("session", workspace);
  const inputId = db.appendUser("session", "run"),
    payload = `unique-payload${"x".repeat(4096)}`,
    input = [{ content: payload, role: "user" }],
    cause = Object.assign(new Error("nested"), {
      requestBodyValues: { input, model: "nested-model" },
    }),
    error = Object.assign(new Error("outer", { cause }), {
      requestBodyValues: { input, model: "outer-model" },
    });
  db.transition("session", {
    kind: "pause",
    runId: required(db.nextInput("session")).runId,
    error: captureError(error),
  });
  const restored = loadTranscript(db.db, "session").queue.find(
      (item) => item.id === inputId,
    )?.error,
    stored = required(db.db.query<{ error_json: string }, []>("SELECT error_json FROM runs").get());
  expect(restored?.details).toEqual({ requestBodyValues: { input, model: "outer-model" } });
  expect(restored?.cause?.details).toEqual({ requestBodyValues: { model: "nested-model" } });
  expect(stored.error_json.split(payload)).toHaveLength(2);
});
test("translations derive their source from the canonical message and follow message deletion", () => {
  using db = makeDb();
  db.createSession("session", workspace);
  db.syncHistory("session", [
    assistantMessage([{ text: "canonical reasoning", type: "reasoning" }], "reasoning"),
  ]);
  storeReasoningTranslation(db.db, "session", {
    messageId: "reasoning",
    source: "not persisted",
    targetLanguage: "zh-CN",
    translated: "译文",
  });
  expect(loadReasoningTranslations(db.db, "session")).toEqual([
    {
      messageId: "reasoning",
      source: "canonical reasoning",
      targetLanguage: "zh-CN",
      translated: "译文",
    },
  ]);
  db.syncHistory("session", []);
  expect(loadReasoningTranslations(db.db, "session")).toEqual([]);
});
