import { rmSync } from "node:fs";
import { join } from "node:path";

import { AccessService } from "../../../src/app/access/service";
import { AppController } from "../../../src/app/controller";
import { createHttpServer } from "../../../src/app/http/transport";
import { createAppMcp } from "../../../src/app/runtime/resources/toolPool";
import { closeAppResources } from "../../../src/app/runtime/shutdown";
import {
  type SessionSubmission,
  submissionForm,
} from "../../../src/contracts/composition/submission";
import { sessionResponseSchema } from "../../../src/contracts/results";
import type { Settings } from "../../../src/domain/settings/definition";
import type { McpToolSnapshot } from "../../../src/domain/tools/definitions";
import { userSettingsDirectory } from "../../../src/infrastructure/configuration/settings/environment";
import { loadSettings } from "../../../src/infrastructure/configuration/settings/load";
import { AskUserRuntime } from "../../../src/infrastructure/toolbox/runtime";
import { eventStream } from "../../runtime/support/modelEndpoint";
import { createTestDirectory } from "../../support/artifacts";
import { writeTestConfiguration } from "../../support/configuration";
import { scopedEnvironment } from "../../support/scopedEnvironment";
export function liveApplication({
  access: accessSettings,
  adapter = "completions",
  requestBodyLimitBytes,
  beforeReply,
}: {
  beforeReply?: () => Promise<void | Response>;
  access?: Partial<Settings["access"]>;
  adapter?: "completions" | "responses-sse";
  requestBodyLimitBytes?: number;
} = {}) {
  const root = createTestDirectory("http-workflow"),
    modelName = adapter === "responses-sse" ? "gpt-6.1-sol" : "test",
    requests: unknown[] = [],
    model = Bun.serve({
      async fetch(request) {
        requests.push(await request.json());
        const reply = await beforeReply?.();
        if (reply) {
          return reply;
        }
        if (adapter === "responses-sse") {
          return responsesReply(modelName);
        }
        const frame = {
            choices: [{ delta: { content: "workflow answer" }, finish_reason: null, index: 0 }],
            created: 1,
            id: `workflow-reply-${requests.length.toString()}`,
            model: modelName,
            object: "chat.completion.chunk",
          },
          ending = { ...frame, choices: [{ delta: {}, finish_reason: "stop", index: 0 }] };
        return eventStream([frame, ending], true);
      },
      hostname: "127.0.0.1",
      port: 0,
    }),
    environment = scopedEnvironment({
      OMITY_HOME: join(root, "home"),
      TEST_KEY: "local-workflow",
    }),
    { context, profileDirectory } = writeTestConfiguration(root, {
      access: accessSettings,
      model: {
        adapter,
        baseURL: new URL("/v1", model.url).href,
        model: modelName,
        reasoning_effort: adapter === "responses-sse" ? "medium" : undefined,
        temperature: adapter === "responses-sse" ? undefined : 0,
      },
      requestBodyLimitBytes,
      userDirectory: userSettingsDirectory(),
    }),
    settings = loadSettings(root, { settingsContext: context }),
    controller = new AppController(root, { settings, settingsContext: context }),
    server = serveTestApp(controller, settings, root),
    url = server.url.origin;
  function submitSession(overrides: Partial<Omit<SessionSubmission, "attachments">> = {}) {
    return fetch(`${url}/api/sessions`, {
      body: submissionForm({ history: [], message: "hello", workspace: root, ...overrides }, []),
      method: "POST",
    });
  }
  return {
    context,
    controller,
    async restoreTools(id: string, snapshot: McpToolSnapshot, workspace: string) {
      await using cleanup = new AsyncDisposableStack();
      const pool = createAppMcp(root, "error", context, new AskUserRuntime(() => {}));
      cleanup.defer(() => pool.close());
      const loaded = await pool.loadSession(
          id,
          controller.database.profiles(id),
          snapshot,
          workspace,
        ),
        resources = cleanup.move();
      return { ...loaded, [Symbol.asyncDispose]: () => resources.disposeAsync() };
    },
    sendMessage(
      id: string,
      content: string,
      draftRevision: number,
      submissionId: string,
      attachments: Parameters<typeof submissionForm>[1] = [],
    ) {
      const body = submissionForm({ content, draftRevision, submissionId }, attachments);
      return fetch(`${url}/api/sessions/${id}/messages`, { body, method: "POST" });
    },
    async createSession(overrides?: Parameters<typeof submitSession>[0]) {
      const response = await submitSession(overrides);
      if (response.status !== 200) {
        throw new Error(`Session creation failed (${response.status}): ${await response.text()}`);
      }
      return sessionResponseSchema.parse(await response.json()).session;
    },
    profileDirectory,
    requests,
    root,
    settings,
    submitSession,
    url,
    async waitForRun(sessionId: string) {
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        const failure = controller.sessions().find(({ id }) => id === sessionId)?.error,
          { queue } = controller.transcript(sessionId);
        if (failure) {
          throw new Error(failure.message, { cause: failure });
        }
        if (queue.length > 0 && queue.every(({ status }) => status === "done")) {
          return;
        }
        await Bun.sleep(25);
      }
      throw new Error(`Session did not finish: ${sessionId}`);
    },
    async [Symbol.asyncDispose]() {
      try {
        await closeAppResources(
          {
            controller,
            releaseLock: () => {},
            server,
          },
          { error: console.error, info: () => {} },
          "SIGTERM",
        );
      } finally {
        await model.stop(true);
        environment.dispose();
        rmSync(root, { force: true, recursive: true });
      }
    },
  };
}
function responsesReply(model: string) {
  const delta = "workflow answer",
    response = { created_at: 1, id: "workflow-response", model },
    content = [{ annotations: [], text: delta, type: "output_text" }],
    item = { content, id: "workflow-message", role: "assistant", type: "message" },
    position = { content_index: 0, item_id: item.id, output_index: 0 },
    usage = { input_tokens: 1, output_tokens: 1 };
  return eventStream([
    { response, type: "response.created" },
    { item: { ...item, content: [] }, output_index: 0, type: "response.output_item.added" },
    { ...position, delta, type: "response.output_text.delta" },
    { item, output_index: 0, type: "response.output_item.done" },
    { response: { usage }, type: "response.completed" },
  ]);
}
export function json(value: unknown, method = "POST"): RequestInit {
  return { body: JSON.stringify(value), headers: { "content-type": "application/json" }, method };
}
export function serveTestApp(controller: AppController, settings: Settings, root: string) {
  return createHttpServer({
    access: new AccessService(settings, controller.database.db),
    controller,
    hostname: "127.0.0.1",
    port: 0,
    settings,
    staticRoot: join(root, "frontend"),
  });
}
