import { expect } from "bun:test";

import type { Page, Request } from "playwright";
import { z } from "zod";

import { compactViewport } from "../../../../src/app/frontend/presentation/preferences";
import { composerDraftBody } from "../../../../src/contracts/commands";
import type { SessionInfo } from "../../../../src/contracts/events";
import type { TranscriptResponse } from "../../../../src/contracts/transcript/records";
import { testSettings } from "../../../support/configuration";
import { browserFixture, type BrowserSession } from "../scrolling/browserSession";
const epoch = crypto.randomUUID();
let sequence = 0;
export const nextStateId = () => `${epoch}:${(++sequence).toString()}`;
export const projectPaths = ["/projects/atlas", "/projects/beacon"] as const;
export const working: SessionInfo = {
  createdAt: 1,
  error: null,
  id: "working",
  status: "streaming",
  stepAvailable: false,
  title: "Working",
  updatedAt: 3,
  workspace: projectPaths[0],
};
export const history: SessionInfo = { ...working, id: "history", status: "idle", title: "History" };
export const fixtureSessions: SessionInfo[] = [
  working,
  history,
  { ...working, id: "other", title: "Other", workspace: projectPaths[1] },
];
export const emptyTranscript: TranscriptResponse = {
  control: "running",
  events: [],
  messageOffset: 0,
  messages: [],
  queue: [],
  reasoningTranslations: [],
  transcriptRevision: 0,
};
export function message(id: number, role: "user" | "assistant", content: string) {
  return { content, createdAt: 1, id, inputId: null, role };
}
export async function setPreparationLayout(page: Page, layout: "compact" | "wide") {
  const compact = layout === "compact",
    widths = compact ? [390, 320, 240] : [1440, 1920, 2560, 3840];
  for (const width of widths) {
    await page.setViewportSize({ height: compact ? 844 : 900, width });
    if ((await page.evaluate((query) => matchMedia(query).matches, compactViewport)) === compact) {
      return;
    }
  }
  throw new Error(`No fixture viewport matches the ${layout} layout: ${compactViewport}`);
}
export async function emitState(
  page: Page,
  name: "session" | "restore" | "deleted",
  value: SessionInfo | { sessions: SessionInfo[] } | { sessionId: string },
  id = nextStateId(),
) {
  await page.evaluate(({ type, init }) => globalThis.dispatchEvent(new MessageEvent(type, init)), {
    type: name,
    init: { data: JSON.stringify(value), lastEventId: id },
  });
}
export async function openPreparation(
  browser: BrowserSession,
  suggestions: { messages?: string[]; predictions?: string[] } = {},
) {
  const { attachments, frontend } = testSettings(),
    stateId = nextStateId();
  const drafts: Record<string, { content: string | null; revision: number }> = {
    "/api/session-preparation": { content: null, revision: 0 },
    "/api/sessions/:id/composer-draft": { content: null, revision: 0 },
  };
  const errors: string[] = [],
    page = await browser.openFixture("/", async (fixture) => {
      await setPreparationLayout(fixture, "wide");
      fixture.on("pageerror", (error) => errors.push(error.message));
      await fixture.addInitScript(() => {
        Object.defineProperty(globalThis, "EventSource", {
          value: class extends EventTarget {
            constructor(url: string) {
              super();
              if (url.endsWith("/state") || url.endsWith("/content")) {
                this.addEventListener = globalThis.addEventListener.bind(globalThis);
              }
            }
            close() {}
          },
        });
      });
      await fixture.route("**/api/**", (route) => {
        const request = route.request(),
          url = new URL(request.url()),
          path = url.pathname
            .slice(url.pathname.indexOf("/api/"))
            .replace(/\/sessions\/[^/]+/u, "/sessions/:id"),
          draft = drafts[path];
        if (draft) {
          if (request.method() === "GET") return route.fulfill({ json: draft });
          const next = composerDraftBody.parse(request.postDataJSON());
          if (path !== "/api/session-preparation" || next.revision > draft.revision)
            drafts[path] = next;
          return route.fulfill({ json: { revision: drafts[path]!.revision } });
        }
        const profile = url.searchParams.get("profile"),
          alternate = profile !== null,
          userMessages =
            suggestions.messages?.map((content, createdAt) => ({ content, createdAt })) ?? [],
          responses: Record<string, unknown> = {
            "/api/access": {
              authenticated: true,
              configured: true,
              credentialCount: 1,
              local: true,
              publicOrigin: "https://example.com",
            },
            "/api/bootstrap": {
              attachments,
              cwd: projectPaths[0],
              frontend: {
                ...frontend,
                reasoningTranslation: { ...frontend.reasoningTranslation, enabled: false },
                transcriptSnapshotThrottleMs: 20,
              },
              profiles: { available: ["alternate", "limited"] },
              sessions: fixtureSessions,
              stateId,
            },
            "/api/session-options": {
              builtInTools: [{ enable: true, id: "choice", name: "ask_choices" }],
              hooks: [
                { enable: !alternate, id: "shared-hook" },
                ...(profile === "limited" ? [] : [{ enable: false, id: "optional-hook" }]),
              ],
              mcpServers: [{ enable: !alternate, id: "shared-server" }],
              model: alternate ? "alternate-model" : "default-model",
              prompts: [{ enable: true, id: "policy.md" }],
              reasoningEffort: alternate ? "medium" : "high",
              skills: [{ description: "Review a draft", enable: false, id: "review-draft" }],
              verbosity: alternate ? "low" : "medium",
            },
            "/api/sessions/:id/file-links/probe": [],
            "/api/sessions/:id/predictions": { predictions: suggestions.predictions ?? [] },
            "/api/sessions/:id/transcript": emptyTranscript,
            "/api/user-messages": { messages: userMessages },
          },
          json = responses[path];

        if (json === undefined) {
          errors.push(`Unexpected API request: ${path}`);
          return route.fulfill({ body: path, status: 500 });
        }
        return route.fulfill({ json });
      });
    });
  await page.locator('input[name="model"]').waitFor();
  await emitState(page, "restore", { sessions: fixtureSessions });
  const sessions = page.getByRole("region", { name: "项目会话" });
  return {
    errors,
    page,
    sessions,
    link: (name: string) => sessions.getByRole("link", { name }),
    projects: page.getByRole("region", { exact: true, name: "项目" }),
    sessionList: page.getByRole("button", { exact: true, name: "会话列表" }),
    forks: page.getByRole("button", { exact: true, name: "Fork" }),
    workspace: page.getByRole("textbox", { name: "工作目录" }),
    editors: page.locator(".cm-content"),
    addPair: page.getByRole("button", { name: "增加消息对" }),
    transcript: (id: string, data: Partial<TranscriptResponse>) =>
      page.route(`**/api/sessions/${id}/transcript`, (route) =>
        route.fulfill({ json: { ...emptyTranscript, ...data } }),
      ),
    async [Symbol.asyncDispose]() {
      await page[Symbol.asyncDispose]();
      expect(errors).toEqual([]);
    },
  };
}

export function preparationFixture(options?: Parameters<typeof browserFixture>[0]) {
  const browser = browserFixture(options);
  return openPreparation.bind(undefined, browser);
}

export async function readSubmission(request: Request) {
  const form = await new Response(new Uint8Array(request.postDataBuffer() ?? []), {
    headers: request.headers(),
  }).formData();
  const value: unknown = JSON.parse(z.string().parse(form.get("submission")));
  return { form, value };
}

export const createdSession = () => ({ session: history, stateId: nextStateId() });
