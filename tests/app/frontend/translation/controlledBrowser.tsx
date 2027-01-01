import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import { Conversation } from "../../../../src/app/frontend/components/Chat/Conversation";
import { i18nReady } from "../../../../src/app/frontend/i18n";
import {
  emptyTranscriptData,
  type TranscriptData,
} from "../../../../src/app/frontend/services/transcript/buffer";
import { transcriptKey } from "../../../../src/app/frontend/services/transcript/query";
import type { TimelineMessage } from "../../../../src/app/frontend/timeline";
import { translationFixture } from "../../../support/browserOptions";

declare global {
  interface Window {
    translationScenario: typeof scenario;
  }
}
const pending: { resolve: (translated: string) => void; source: string }[] = [],
  disabled = { ...translationFixture, enabled: false },
  container = document.querySelector("#root")!,
  calls: string[] = [],
  reversions: string[] = [],
  client = new QueryClient();
Object.defineProperty(navigator, "languages", { configurable: true, value: ["zh-CN"] });
Object.defineProperty(globalThis, "LanguageDetector", {
  configurable: true,
  value: {
    create: () =>
      Promise.resolve({
        destroy() {},
        detect: () => Promise.resolve([{ confidence: 0.99, detectedLanguage: "en" }]),
      }),
  },
});
Object.defineProperty(globalThis, "Translator", {
  configurable: true,
  value: {
    availability: () => Promise.resolve("available"),
    create: () =>
      Promise.resolve({
        destroy() {},
        translate(source: string, options?: { signal?: AbortSignal }) {
          calls.push(source);
          const { promise, reject, resolve } = Promise.withResolvers<string>(),
            item = { resolve, source };
          pending.push(item);
          options?.signal?.addEventListener(
            "abort",
            () => {
              const index = pending.indexOf(item);
              if (index !== -1) {
                pending.splice(index, 1);
              }
              reject(options.signal?.reason);
            },
            { once: true },
          );
          return promise;
        },
      }),
  },
});

await i18nReady;
const root = createRoot(container);
let sessionId = "translation";
const scenario = {
  calls,
  pending,
  reversions,
  complete(source: string, translated: string) {
    const index = pending.findIndex((item) => item.source === source);
    if (index === -1) {
      throw new Error(`No pending translation for ${source}`);
    }
    pending.splice(index, 1)[0]!.resolve(translated);
  },
  render(messages: TimelineMessage[], id = "translation", enabled = true) {
    sessionId = id;
    flushSync(() => {
      root.render(
        <QueryClientProvider client={client}>
          <Conversation
            sessionId={id}
            messages={messages}
            translationSettings={enabled ? translationFixture : disabled}
          />
        </QueryClientProvider>,
      );
    });
  },
  restore(reasoningTranslations: TranscriptData["reasoningTranslations"]) {
    client.setQueryData<TranscriptData>(transcriptKey(sessionId), {
      ...emptyTranscriptData,
      reasoningTranslations,
    });
  },
  watch(source: string) {
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.oldValue?.startsWith(source)) {
          reversions.push(record.oldValue);
        }
      }
      if (document.querySelector("section")?.textContent.includes(source)) {
        reversions.push(source);
      }
    });
    observer.observe(container, {
      characterData: true,
      characterDataOldValue: true,
      childList: true,
      subtree: true,
    });
  },
};
scenario.render([]);
globalThis.window.translationScenario = scenario;
