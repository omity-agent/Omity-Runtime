import type { Database } from "bun:sqlite";

import type { DisplayMessage } from "../contracts/transcript/records";
import {
  contentToText,
  messageContentParts,
  messageContentToText,
  toolPartText,
} from "../domain/conversation/content";
import { type ConversationMessage } from "../domain/conversation/messages";
import { messageReasoning } from "../domain/conversation/reasoning";
import { toolOutputSnapshot } from "../domain/tools/snapshots";
import { resolvePromptTemp } from "../infrastructure/configuration/prompts/compose";
import { tempDirectory } from "../infrastructure/configuration/storagePaths";
import {
  transcriptEvents,
  transcriptMessageRows,
} from "../infrastructure/database/projections/transcriptRows";
import { transcriptInputRows } from "../infrastructure/database/records/execution/queue/workItems";
import {
  readControlRecord,
  readDefinitionRecord,
  readTranscriptRevisionRecord,
} from "../infrastructure/database/records/session/metadata";
import {
  firstChangedPosition,
  replayDeltas,
} from "../infrastructure/database/records/transcript/journal";
import { decodeMessage } from "../infrastructure/database/records/transcript/messages/serialization";
import { loadReasoningTranslations } from "../infrastructure/database/records/transcript/reasoningTranslations";
import { readTempKey } from "../infrastructure/database/session/folders";
import { runTransaction } from "../infrastructure/database/sqlite/connection";
import { prependInstructions } from "./transcript/instructions";
import { extractToolActivity } from "./transcript/toolActivity";
export function resumeTranscript(db: Database, sessionId: string, base?: number) {
  return runTransaction(db, () => {
    const transcriptRevision = readTranscriptRevisionRecord(db, sessionId);
    return {
      deltas: base === undefined ? [] : replayDeltas(db, sessionId, base, transcriptRevision),
      point: { transcriptRevision },
    };
  });
}
export function loadTranscript(db: Database, sessionId: string, base?: number) {
  return runTransaction(db, () => {
    const transcriptRevision = readTranscriptRevisionRecord(db, sessionId),
      position = firstChangedPosition(db, sessionId, base, transcriptRevision),
      { messages, offset } = readMessages(db, sessionId, position);
    return {
      control: readControlRecord(db, sessionId),
      events: transcriptEvents(db, sessionId),
      messageOffset: offset,
      messages,
      queue: transcriptInputRows(db, sessionId),
      reasoningTranslations: loadReasoningTranslations(db, sessionId),
      transcriptRevision,
    };
  });
}
function readMessages(db: Database, sessionId: string, position: number | null) {
  if (position === null) {
    return { messages: [], offset: null };
  }
  const instructions = readDefinitionRecord(db, sessionId).prefix.systemPrompt,
    messages = transcriptMessageRows(db, sessionId, position).map(toDisplayMessage);
  if (position !== 0) {
    return { messages, offset: position + (instructions.trim() ? 1 : 0) };
  }
  const prompt = resolvePromptTemp(instructions, tempDirectory(readTempKey(db, sessionId)));
  return { messages: prependInstructions(messages, prompt), offset: 0 };
}
function toDisplayMessage(row: ReturnType<typeof transcriptMessageRows>[number]): DisplayMessage {
  const message = decodeMessage(row.messageJson, row.sourceId),
    { role } = message,
    contentParts = message.role === "assistant" ? messageContentParts(message) : undefined,
    tool =
      message?.role === "tool"
        ? { callId: message.toolCallId, output: toolOutputSnapshot(message) }
        : undefined,
    content = tool
      ? tool.output.parts.map(toolPartText).join("")
      : (contentParts?.join("") ?? contentToText(message.content)),
    copyContent = message.role === "assistant" ? messageContentToText(message) : content;
  return {
    id: row.id,
    ...(row.batchSize === null ? {} : { batchSize: row.batchSize }),
    ...(message.id ? { sourceId: message.id } : {}),
    content,
    ...(copyContent === content ? {} : { copyContent }),
    ...(contentParts && contentParts.length > 0 ? { contentParts } : {}),
    ...(tool
      ? {
          toolCallId: tool.callId,
          toolOutputs: { [tool.callId]: tool.output },
        }
      : {}),
    inputId: row.inputId,
    reasoning: messageReasoning(message),
    role,
    ...extractToolActivity(message),
    createdAt: row.createdAt,
    tokenCount: row.tokenCount,
    usage: modelTokenUsage(message),
  };
}
export function modelTokenUsage(message: ConversationMessage): DisplayMessage["usage"] {
  const usage = message.role === "assistant" ? message.usage : undefined;
  if (!usage) {
    return undefined;
  }
  return {
    cacheReadTokens: usage.cacheRead,
    estimatedCacheHitRate: usage.estimatedCacheHitRate,
    inputTokens: usage.input,
    outputTokens: usage.output,
  };
}
