import type { ModelMessage } from "ai";

import { type ConversationMessage } from "../../../domain/conversation/messages";
import { countTokens } from "../../../domain/conversation/tokenizer";
import { localize } from "../../../i18n/server";

export function estimateCacheHitRate(
  messages: ConversationMessage[],
  modelMessages: ModelMessage[],
) {
  const previousIndex = messages.findLastIndex(
      (message) => message.role === "assistant" && message.usage !== undefined,
    ),
    previous = messages[previousIndex];
  if (previous?.role !== "assistant") {
    return 0;
  }
  const previousTokens = previous.usage?.input;
  if (previousTokens === undefined) {
    return undefined;
  }
  if (previousTokens === 0) {
    return 0;
  }
  const suffixTokens = countTokens(JSON.stringify(modelMessages.slice(previousIndex))),
    estimatedInputTokens = previousTokens + suffixTokens;
  if (!Number.isSafeInteger(estimatedInputTokens)) {
    throw new TypeError(localize("agent:model.cacheInputTokensUnsafe"));
  }
  return previousTokens / estimatedInputTokens;
}
