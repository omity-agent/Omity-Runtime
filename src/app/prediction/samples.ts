import type { Database } from "bun:sqlite";

import { contentToText, messageContentToText } from "../../domain/conversation/content";
import { localCalls } from "../../domain/conversation/messages";
import { countTokens } from "../../domain/conversation/tokenizer";
import { localize } from "../../i18n/server";
import { predictionHistory } from "../../infrastructure/database/projections/userHistory";
import { decodeMessage } from "../../infrastructure/database/records/transcript/messages/serialization";
export interface PredictionSample {
  assistant: string;
  contextTokens: number;
  createdAt: number;
  id: string;
  user: string;
  userTokens: number;
}
export function loadPredictionSnapshot(db: Database) {
  const { messages, sessionUpdates } = predictionHistory(db),
    samples: PredictionSample[] = [];
  for (const sessionMessages of Map.groupBy(messages, (row) => row.session_id).values()) {
    let contextTokens = 0,
      latestAssistant: { content: string; id: string } | undefined;
    for (const row of sessionMessages) {
      const message = decodeMessage(row.message_json, row.source_id),
        content =
          message.role === "assistant"
            ? messageContentToText(message)
            : contentToText(message.content),
        tokenCount = row.token_count ?? countTokens(content);
      contextTokens = addTokens(contextTokens, tokenCount);
      if (message?.role === "assistant") {
        latestAssistant =
          content.trim() && localCalls(message).length === 0
            ? { content, id: row.source_id }
            : undefined;
      } else if (message?.role === "user" && latestAssistant) {
        samples.push({
          assistant: latestAssistant.content,
          contextTokens: contextTokens - tokenCount,
          createdAt: row.created_at,
          id: `${row.session_id}:${latestAssistant.id}:${row.source_id}`,
          user: content,
          userTokens: tokenCount,
        });
        latestAssistant = undefined;
      }
    }
  }
  return { samples, sessionUpdates };
}
function addTokens(left: number, right: number) {
  const result = left + right;
  if (!Number.isSafeInteger(result)) {
    throw new TypeError(localize("application:prediction.contextTokenCountUnsafe"));
  }
  return result;
}
