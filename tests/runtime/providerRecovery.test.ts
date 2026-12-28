import { afterEach, expect, spyOn, test } from "bun:test";

import { restrictedModelFetch } from "../../src/agent/model/restrictedFetch";
import { reportBrowserWarning } from "../../src/app/frontend/services/events/console";
import { type ErrorDetails, summarizeError } from "../../src/failures/details";
import { transcriptInputRows } from "../../src/infrastructure/database/records/execution/queue/workItems";
import { installNetworking } from "../../src/infrastructure/network/installNetworking";
import { processInput } from "../../src/runtime/consumeInputs";
import { isRetryableModelError } from "../../src/runtime/transientErrors";
import type { BrowserWarning } from "../../src/types";
import { cleanupDatabaseDirs, required, workspace } from "../support/database";
import { agentFixture } from "./support/agentFixture";
import { providerFailures, recoveringModel, websocketFailures } from "./support/failureResponses";
import { generationFailures } from "./support/generationFailures";
interface ModelFailureCase {
  errorName?: string;
  expectedError?: Partial<ErrorDetails>;
  name: string;
  response: () => Response | Promise<Response>;
  retryable: boolean;
}
const modelFailures: ModelFailureCase[] = [...providerFailures, ...generationFailures];
afterEach(cleanupDatabaseDirs);
test.each(modelFailures)("handles $name during model execution", async (failure) => {
  const model = recoveringModel(failure.response);
  using fixture = agentFixture({ model });
  const { context, db } = fixture,
    warnings: BrowserWarning[] = [],
    loggedError = spyOn(context.logger, "error").mockReturnValue();
  context.settings.model.maxConcurrentRequests = 1;
  context.settings.model.reasoning_effort = "high";
  context.settings.model.retryDelayMs = 1;
  context.settings.model.temperature = undefined;
  context.observer = {
    token: () => {},
    warning: (_sessionId, warning) => {
      warnings.push(warning);
      db.appendUser("target", "follow-up during retry");
    },
  };
  try {
    db.resetSession("target", workspace);
    db.appendUser("target", "hello");
    await processInput(context, required(db.nextInput("target")));
    expect(model.doStreamCalls).toHaveLength(failure.retryable ? 2 : 1);
    if (failure.retryable) {
      expect(db.nextInput("target")).toBeNull();
      expect(db.history("target").at(-1)?.content).toMatchObject([
        { text: "recovered", type: "text" },
      ]);
      expect(model.doStreamCalls[0]?.prompt).not.toContainEqual({
        content: [{ text: "follow-up during retry", type: "text" }],
        role: "user",
      });
      expect(model.doStreamCalls[1]?.prompt).toContainEqual({
        content: [{ text: "follow-up during retry", type: "text" }],
        role: "user",
      });
      expect(loggedError).not.toHaveBeenCalled();
      expect(warnings).toHaveLength(1);
      const warning = required(warnings[0]);
      expect(warning).toMatchObject({
        code: "model_api_unavailable",
        details: { attempt: 1 },
      });
      if (failure.errorName) {
        expect(warning.details).toMatchObject({ error: { name: failure.errorName } });
      }
      if (failure.expectedError) {
        expect(warning.details.error).toMatchObject(failure.expectedError);
      }
      expect(isRetryableModelError(warning.details)).toBe(true);
    } else {
      expect(db.nextInput("target")?.status).toBe("paused");
      expect(loggedError).toHaveBeenCalledTimes(1);
      expect(warnings).toEqual([]);
      if (failure.expectedError) {
        const error = required(transcriptInputRows(db.db, "target").at(-1)?.error);
        expect(error).toMatchObject({ ...failure.expectedError, name: failure.errorName });
        expect(isRetryableModelError(error)).toBe(false);
      }
    }
  } finally {
    loggedError.mockRestore();
  }
});
test.each(websocketFailures)("handles $name during model execution", async (failure) => {
  await using resources = new AsyncDisposableStack();
  const target = Bun.serve({
    fetch: (request, server) =>
      server.upgrade(request) ? undefined : new Response(null, { status: 404 }),
    hostname: "127.0.0.1",
    port: 0,
    websocket: {
      message(socket) {
        if (failure.event) {
          socket.send(JSON.stringify(failure.event));
        } else {
          socket.terminate();
        }
      },
    },
  });
  resources.defer(() => target.stop(true));
  resources.defer(installNetworking(() => undefined));
  const fetchResponse = restrictedModelFetch("responses", {}, { apiKey: "test-key" }),
    model = recoveringModel((signal) => {
      const timeout = AbortSignal.timeout(3000);
      return fetchResponse(new URL("/responses", target.url), {
        body: JSON.stringify({ input: [], model: "test-model" }),
        method: "POST",
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
    });
  using fixture = agentFixture({ model }),
    loggedError = spyOn(fixture.context.logger, "error").mockReturnValue(),
    loggedWarning = spyOn(console, "warn").mockReturnValue();
  const { context, db } = fixture,
    warnings: BrowserWarning[] = [],
    reportedFailures: ErrorDetails[] = [];
  context.settings.model.maxConcurrentRequests = 1;
  context.settings.model.retryDelayMs = 1;
  context.observer = {
    failure: (_sessionId, error) => reportedFailures.push(error),
    token: () => {},
    warning: (_sessionId, warning) => warnings.push(warning),
  };
  db.resetSession("target", workspace);
  db.appendUser("target", "hello");
  await processInput(context, required(db.nextInput("target")));
  expect(model.doStreamCalls).toHaveLength(failure.retryable ? 2 : 1);
  let error: ErrorDetails;
  if (failure.retryable) {
    expect(db.history("target").at(-1)?.content).toMatchObject([
      { text: "recovered", type: "text" },
    ]);
    expect(db.nextInput("target")).toBeNull();
    expect(loggedError).not.toHaveBeenCalled();
    expect(reportedFailures).toEqual([]);
    expect(warnings).toHaveLength(1);
    const warning = required(warnings[0]);
    expect(warning.details.attempt).toBe(1);
    ({ error } = warning.details);
    reportBrowserWarning(warning);
    expect(loggedWarning).toHaveBeenCalledWith(warning.message, {
      ...warning.details,
      error: summarizeError(error),
    });
  } else {
    const paused = required(db.nextInput("target"));
    expect(paused.status).toBe("paused");
    error = required(
      transcriptInputRows(db.db, "target").find(({ id }) => id === paused.id)?.error,
    );
    expect(loggedError).toHaveBeenCalledTimes(1);
    expect(reportedFailures).toEqual([error]);
    expect(warnings).toEqual([]);
    expect(loggedWarning).not.toHaveBeenCalled();
  }
  expect(error).toMatchObject({
    cause: {
      details: failure.errorDetails,
      ...(failure.message === undefined ? {} : { message: failure.message }),
      name: failure.errorName,
    },
    name: "AI_APICallError",
  });
  expect(isRetryableModelError(error)).toBe(failure.retryable);
  const summary = summarizeError(error),
    cause = required(summary.causes?.[0]);
  expect(summary.causes).toHaveLength(1);
  expect(JSON.stringify(summary)).not.toContain("Unknown error");
  if (failure.message === undefined) {
    expect(cause).not.toHaveProperty("message");
  } else {
    expect(error.message).toBe(failure.message);
    expect(summary.message).toBe(failure.message);
    expect(cause.message).toBe(failure.message);
  }
});
