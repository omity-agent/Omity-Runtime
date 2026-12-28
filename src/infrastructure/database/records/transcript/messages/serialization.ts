import {
  type ConversationMessage,
  conversationSchema,
} from "../../../../../domain/conversation/messages";
import { countTokens } from "../../../../../domain/conversation/tokenizer";
import { localize } from "../../../../../i18n/server";
export function decodeMessage(value: string, id: string): ConversationMessage {
  return { ...conversationSchema.parse(JSON.parse(value) as unknown), id };
}
export interface MessageInsert {
  messageJson: string;
  sourceId: string;
  tokenCount: number | null;
}
export function messageInsert(message: ConversationMessage): MessageInsert {
  return { ...serializeMessage(message), tokenCount: messageTokenCount(message) };
}
export function serializeMessage(message: ConversationMessage) {
  if (!message.id) {
    throw new Error(localize("database:messages.persistentIdMissing"));
  }
  const { id, ...entry } = message;
  return {
    messageJson: JSON.stringify(entry),
    sourceId: id,
  };
}
export function messageTokenCount(message: ConversationMessage) {
  return message?.role === "user" ? countTokens(message.content) : null;
}
