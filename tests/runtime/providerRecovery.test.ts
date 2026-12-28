import { afterEach, expect, spyOn, test } from "bun:test";

import { reportBrowserWarning } from "../../src/app/frontend/services/events/console";
import type { ModelRetryWarning } from "../../src/domain/execution/retryWarning";
import { type ErrorDetails, summarizeError } from "../../src/failures/details";
import { isRetryableModelError } from "../../src/failures/modelRetry";
import { transcriptInputRows } from "../../src/infrastructure/database/records/execution/queue/workItems";
import { responsesRequest, socketEndpoint } from "../infrastructure/network/responsesRequest";
import { cleanupDatabaseDirs, required } from "../support/database";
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
  const followUp = "follow-up during retry";
  using fixture = agentFixture({ model: recoveringModel(failure.response) });
  const { model, db, context } = fixture;
  context.settings.model.reasoning_effort = "high";
  context.settings.model.temperature = undefined;
  const { warning, error } = await runFailure(fixture, failure.retryable, () =>
    db.appendUser("target", followUp),
  );
  if (warning) {
    const message = { content: [{ text: followUp, type: "text" as const }], role: "user" as const };
    expect(model.doStreamCalls[0]?.prompt).not.toContainEqual(message);
    expect(model.doStreamCalls[1]?.prompt).toContainEqual(message);
    if (failure.errorName) {
      expect(warning.details).toMatchObject({ error: { name: failure.errorName } });
    }
    if (failure.expectedError) {
      expect(warning.details.error).toMatchObject(failure.expectedError);
    }
    expect(isRetryableModelError(warning.details)).toBe(true);
  } else if (failure.expectedError) {
    expect(error).toMatchObject({ ...failure.expectedError, name: failure.errorName });
    expect(isRetryableModelError(error)).toBe(false);
  }
});
async function runFailure(
  fixture: ReturnType<typeof agentFixture>,
  retryable: boolean,
  onRetry?: () => void,
) {
  const { context, model, db } = fixture,
    warnings: ModelRetryWarning[] = [],
    failures: ErrorDetails[] = [];
  using loggedError = spyOn(context.logger, "error").mockReturnValue();
  context.settings.model.maxConcurrentRequests = 1;
  context.settings.model.retryDelayMs = 1;
  context.observer = {
    failure: (_, error) => failures.push(error),
    token: () => {},
    warning: (_, warning) => {
      warnings.push(warning);
      onRetry?.();
    },
  };
  fixture.start("hello");
  await fixture.run();
  expect(model.doStreamCalls).toHaveLength(retryable ? 2 : 1);
  expect(loggedError).toHaveBeenCalledTimes(retryable ? 0 : 1);
  if (retryable) {
    expect(db.nextInput("target")).toBeNull();
    expect(db.history("target").at(-1)?.content).toMatchObject([
      { text: "recovered", type: "text" },
    ]);
    expect(failures).toEqual([]);
    expect(warnings).toHaveLength(1);
    const warning = required(warnings[0]);
    expect(warning).toMatchObject({ code: "model_api_unavailable", details: { attempt: 1 } });
    return { error: warning.details.error, warning };
  }
  const paused = required(db.nextInput("target"));
  expect(paused.status).toBe("paused");
  const error = required(
    transcriptInputRows(db.db, "target").find((row) => row.id === paused.id)?.error,
  );
  expect(failures).toEqual([error]);
  expect(warnings).toEqual([]);
  return { error };
}
test.each(websocketFailures)("handles $name during model execution", async (failure) => {
  await using resources = new AsyncDisposableStack();
  const url = socketEndpoint(resources, {
      message(socket) {
        if (failure.event) {
          socket.send(JSON.stringify(failure.event));
        } else {
          socket.terminate();
        }
      },
    }),
    model = recoveringModel((signal) => {
      const timeout = AbortSignal.timeout(3000);
      return responsesRequest(url, {
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
    });
  using fixture = agentFixture({ model }),
    loggedWarning = spyOn(console, "warn").mockReturnValue();
  const { warning, error } = await runFailure(fixture, failure.retryable);
  if (warning) {
    reportBrowserWarning(warning);
    expect(loggedWarning).toHaveBeenCalledWith(warning.message, {
      ...warning.details,
      error: summarizeError(error),
    });
  } else {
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
