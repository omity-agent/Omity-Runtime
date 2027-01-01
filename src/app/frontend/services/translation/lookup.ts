import type { ReasoningTranslation } from "../../../../contracts/transcript/records";
import type { TimelinePart } from "../../timeline";

export type ReasoningPart = Extract<TimelinePart, { type: "reasoning" }>;
const languages = new Map<string, string>();
function baseLanguage(tag: string) {
  return languages.getOrInsertComputed(tag, (value) => new Intl.Locale(value).language);
}

export function remember(current: ReasoningTranslation[] = [], incoming: ReasoningTranslation) {
  const { source, targetLanguage } = incoming;
  if (
    current.some((item) => item.targetLanguage === targetLanguage && item.source.startsWith(source))
  )
    return current;
  return [
    ...current.filter(
      (item) => item.targetLanguage !== targetLanguage || !source.startsWith(item.source),
    ),
    incoming,
  ];
}
export class TranslationIndex {
  private readonly saved: Map<string, ReasoningTranslation[]>;

  constructor(
    translations: ReasoningTranslation[],
    readonly sessionId: string,
    readonly enabled: boolean,
  ) {
    this.saved = Map.groupBy(translations, (item) => item.messageId);
  }

  private *matches(messageId: string, content: string, live?: readonly ReasoningTranslation[]) {
    for (const item of this.saved.get(messageId) ?? []) {
      if (item.source === content) {
        yield item;
      }
    }
    for (const item of live ?? []) {
      if (content.startsWith(item.source)) {
        yield item;
      }
    }
  }

  persisted(messageId: string, content: string, targetLanguage: string) {
    return this.matches(messageId, content).find((item) => item.targetLanguage === targetLanguage);
  }

  display(
    messageId: string,
    content: string,
    preferred: readonly string[],
    live?: readonly ReasoningTranslation[],
  ) {
    let best: ReasoningTranslation | undefined,
      priority = Infinity;
    for (const item of this.matches(messageId, content, live)) {
      const language = baseLanguage(item.targetLanguage),
        rank = preferred.findIndex((tag) => baseLanguage(tag) === language);
      if (rank < 0 || rank > priority) {
        continue;
      }
      if (rank < priority || !best || item.source.length > best.source.length) {
        best = item;
        priority = rank;
      }
    }
    return best ? best.translated + content.slice(best.source.length) : content;
  }
}
