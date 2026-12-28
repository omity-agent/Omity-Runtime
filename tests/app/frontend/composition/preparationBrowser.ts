import type { Page } from "playwright";

import { compactViewport } from "../../../../src/app/frontend/presentation/preferences";
import { composerDraftBody } from "../../../../src/contracts/commands";
import type { SessionInfo } from "../../../../src/contracts/events";
import type { TranscriptResponse } from "../../../../src/contracts/transcript/records";
import { testSettings } from "../../../support/configuration";
import type { BrowserSession } from "../scrolling/browserSession";
const epoch = crypto.randomUUID();
let sequence = 0;
export const nextStateId = () => `${epoch}:${(++sequence).toString()}`;
export const projectPaths = ["/projects/atlas", "/projects/beacon"];
const working: SessionInfo = {
  createdAt: 1,
  error: null,
  id: "working",
  status: "streaming",
  stepAvailable: false,
  title: "Working",
  updatedAt: 3,
  workspace: projectPaths[0]!,
};
export const fixtureSessions: SessionInfo[] = [
  working,
  { ...working, id: "history", status: "idle", title: "History" },
  { ...working, id: "other", title: "Other", workspace: projectPaths[1]! },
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
  return { content, createdAt: 1, id, inputId: null, reasoning: "", role, toolCalls: [] };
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
  await page.evaluate(
    ({ data, type, lastEventId }) => {
      globalThis.dispatchEvent(new MessageEvent(type, { data, lastEventId }));
    },
    { data: JSON.stringify(value), lastEventId: id, type: name },
  );
}
export async function openPreparation(
  browser: BrowserSession,
  suggestions: { messages?: string[]; predictions?: string[] } = {},
) {
  const { attachments, frontend } = testSettings(),
    stateId = nextStateId();
  let draft: { content: string | null; revision: number } = { content: null, revision: 0 },
    composer: typeof draft = { content: null, revision: 0 };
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
        const url = new URL(route.request().url()),
          path = url.pathname
            .slice(url.pathname.indexOf("/api/"))
            .replace(/\/sessions\/[^/]+/u, "/sessions/:id"),
          alternate = url.searchParams.has("profile"),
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
                ...(url.searchParams.get("profile") === "limited"
                  ? []
                  : [{ enable: false, id: "optional-hook" }]),
              ],
              mcpServers: [{ enable: !alternate, id: "shared-server" }],
              model: alternate ? "alternate-model" : "default-model",
              prompts: [{ enable: true, id: "policy.md" }],
              reasoningEffort: alternate ? "medium" : "high",
              skills: [{ description: "Review a draft", enable: false, id: "review-draft" }],
              verbosity: alternate ? "low" : "medium",
            },
            "/api/session-preparation": draft,
            "/api/sessions/:id/composer-draft": composer,
            "/api/sessions/:id/file-links/probe": [],
            "/api/sessions/:id/predictions": { predictions: suggestions.predictions ?? [] },
            "/api/sessions/:id/transcript": emptyTranscript,
            "/api/user-messages": {
              messages: (suggestions.messages ?? []).map((content, createdAt) => ({
                content,
                createdAt,
              })),
            },
          },
          json = responses[path];
        if (path === "/api/session-preparation" && route.request().method() !== "GET") {
          const next = composerDraftBody.parse(route.request().postDataJSON());
          if (next.revision > draft.revision) {
            draft = next;
          }
          return route.fulfill({ json: { revision: draft.revision } });
        }
        if (path.endsWith("/composer-draft") && route.request().method() !== "GET") {
          composer = composerDraftBody.parse(route.request().postDataJSON());
          return route.fulfill({ json: { revision: composer.revision } });
        }
        if (json === undefined) {
          errors.push(`Unexpected API request: ${path}`);
          return route.fulfill({ body: path, status: 500 });
        }
        return route.fulfill({ json });
      });
    });
  await page.locator('input[name="model"]').waitFor();
  await emitState(page, "restore", { sessions: fixtureSessions });
  return { errors, page };
}
