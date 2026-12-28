import { type BaseMessage, HumanMessage } from "@langchain/core/messages";

import { localize } from "../../../../../i18n/server";
import { contentToText } from "../../../../../runtime/content";
import { countTokens } from "../../../../../runtime/tokenizer";
import { encodeMessage } from "./payload";
export interface MessageInsert {
  messageJson: string;
  sourceId: string;
  tokenCount: number | null;
}
export function messageInsert(message: BaseMessage): MessageInsert {
  return { ...serializeMessage(message), tokenCount: messageTokenCount(message) };
}
export function serializeMessage(message: BaseMessage) {
  if (!message.id) {
    throw new Error(localize("database:messages.persistentIdMissing"));
  }
  return {
    messageJson: JSON.stringify(encodeMessage(message)),
    sourceId: message.id,
  };
}
export function messageTokenCount(message: BaseMessage) {
  return HumanMessage.isInstance(message) ? countTokens(contentToText(message.content)) : null;
}
