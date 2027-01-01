import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  type ReactNode,
  useContext,
  useDeferredValue,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
} from "react";
import { useTranslation } from "react-i18next";

import type { ReasoningTranslation, TimelineMessage } from "../../timeline";
import { type FrontendSettings, saveReasoningTranslation } from "../client";
import { reportError } from "../errors";
import { emptyTranscriptData, type TranscriptData } from "../transcript/buffer";
import { transcriptKey } from "../transcript/query";
import { browserTranslationSupported, preferredTranslationLanguage } from "./browser";
import { ReasoningTranslationCoordinator } from "./coordinator";
import { type ReasoningPart, remember, TranslationIndex } from "./lookup";

const TranslationContext = createContext<TranslationIndex | undefined>(undefined);

function translationKey(sessionId?: string, messageId?: string) {
  return [...transcriptKey(sessionId ?? ""), "translation", messageId] as const;
}
function selectTranslations(data: TranscriptData) {
  return data.reasoningTranslations;
}

export function ReasoningTranslations({
  children,
  messages,
  sessionId,
  settings,
}: {
  children: ReactNode;
  messages: TimelineMessage[];
  sessionId: string;
  settings: FrontendSettings["reasoningTranslation"];
}) {
  const { data: saved = emptyTranscriptData.reasoningTranslations } = useQuery({
      queryFn: skipToken,
      queryKey: transcriptKey(sessionId),
      select: selectTranslations,
    }),
    index = useMemo(
      () => new TranslationIndex(saved, sessionId, settings.enabled),
      [saved, sessionId, settings.enabled],
    );
  useTranslationQueue(sessionId, messages, settings, index);
  return <TranslationContext value={index}>{children}</TranslationContext>;
}

let unsupportedWarningPrinted = false;

function useTranslationQueue(
  sessionId: string,
  messages: TimelineMessage[],
  { highConfidenceThreshold, minimumIntervalMs }: FrontendSettings["reasoningTranslation"],
  index: TranslationIndex,
) {
  const { t } = useTranslation("translation"),
    view = useDeferredValue(messages),
    coordinator = useRef<ReasoningTranslationCoordinator | undefined>(undefined),
    { enabled } = index,
    client = useQueryClient(),
    initialize = useEffectEvent((active: ReasoningTranslationCoordinator) => {
      active.update(view, index);
    });
  useEffect(() => {
    coordinator.current?.update(view, index);
  }, [index, view]);
  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    if (!browserTranslationSupported()) {
      if (!unsupportedWarningPrinted) {
        unsupportedWarningPrinted = true;
        console.warn(t("unsupported"));
      }
      return undefined;
    }
    const active = new ReasoningTranslationCoordinator({
      highConfidenceThreshold,
      minimumIntervalMs,
      onTranslation: (result) =>
        client.setQueryData<ReasoningTranslation[]>(
          translationKey(sessionId, result.messageId),
          (previous) => remember(previous, result),
        ),
      persist: async (result) => {
        const saved = await saveReasoningTranslation(sessionId, result);
        client.setQueryData<TranscriptData>(transcriptKey(sessionId), (current) => {
          if (!current) return undefined;
          const others = current.reasoningTranslations.filter(
            (item) =>
              item.messageId !== saved.messageId || item.targetLanguage !== saved.targetLanguage,
          );
          return { ...current, reasoningTranslations: [...others, saved] };
        });
      },
      reportError,
      targetLanguage: preferredTranslationLanguage(),
    });
    coordinator.current = active;
    initialize(active);
    return () => {
      active.close();
      coordinator.current = undefined;
    };
  }, [highConfidenceThreshold, minimumIntervalMs, sessionId, client, enabled, t]);
}

export function useTranslatedReasoning({ content, messageId }: ReasoningPart) {
  const index = useContext(TranslationContext),
    preferred = navigator.languages,
    { data: live } = useQuery<ReasoningTranslation[]>({
      queryFn: skipToken,
      queryKey: translationKey(index?.sessionId, messageId),
    });
  return messageId && index
    ? index.display(messageId, content, preferred, index.enabled ? live : undefined)
    : content;
}
