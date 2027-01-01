import type { Database } from "bun:sqlite";

import { compactStream } from "../contracts/transcript/compactStream";
import type { DisplayMessage, TranscriptResponse } from "../contracts/transcript/records";
import { toolPartText } from "../domain/conversation/content";
import { type ConversationMessage } from "../domain/conversation/messages";
import { toolOutputSnapshot } from "../domain/tools/snapshots";
import { serverI18n } from "../i18n/server";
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
import { assistantParts } from "./transcript/assistantParts";
import { prependInstructions } from "./transcript/instructions";
export function resumeTranscript(db: Database, sessionId: string, base?: number) {
  return runTransaction(db, () => {
    const transcriptRevision = readTranscriptRevisionRecord(db, sessionId);
    return {
      deltas: base === undefined ? [] : replayDeltas(db, sessionId, base, transcriptRevision),
      point: { transcriptRevision },
    };
  });
}
export function loadTranscript(db: Database, sessionId: string, base?: number): TranscriptResponse {
  return runTransaction(db, () => {
    const transcriptRevision = readTranscriptRevisionRecord(db, sessionId),
      position = firstChangedPosition(db, sessionId, base, transcriptRevision),
      { messages, offset } = readMessages(db, sessionId, position);
    return {
      control: readControlRecord(db, sessionId),
      events: compactStream(
        transcriptEvents(db, sessionId),
        serverI18n.getFixedT(null, "diagnostics"),
      ),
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
    common = {
      id: row.id,
      ...(row.batchSize === null ? {} : { batchSize: row.batchSize }),
      sourceId: message.id,
      inputId: row.inputId,
      createdAt: row.createdAt,
      tokenCount: row.tokenCount,
      usage: modelTokenUsage(message),
    };
  if (message.role === "assistant")
    return { ...common, ...assistantParts(message, row.id, row.batchSize !== null) };
  if (message.role === "user") return { ...common, role: message.role, content: message.content };
  const output = toolOutputSnapshot(message);
  return {
    ...common,
    role: message.role,
    content: output.parts.map(toolPartText).join(""),
    toolCallId: message.toolCallId,
    toolOutputs: { [message.toolCallId]: output },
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
