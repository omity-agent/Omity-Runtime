import type { Database } from "bun:sqlite";

import { type BaseMessage, ToolMessage } from "@langchain/core/messages";

import { readReportedUsage } from "../agent/model/usage/reportedTokens";
import { localize } from "../i18n/server";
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
import { loadFileLinkSets } from "../infrastructure/database/records/transcript/matchedFiles";
import { decodeMessage } from "../infrastructure/database/records/transcript/messages/hydration";
import { loadReasoningTranslations } from "../infrastructure/database/records/transcript/reasoningTranslations";
import { streamEventCursor } from "../infrastructure/database/records/transcript/streamEvents";
import { runTransaction } from "../infrastructure/database/sqlite/connection";
import {
  contentToText,
  messageContentParts,
  messageContentToText,
  toolPartText,
} from "../runtime/content";
import { messageReasoning } from "../runtime/reasoning";
import { toolOutputSnapshot } from "../runtime/tools/snapshots";
import type { DisplayMessage } from "./timeline";
import { prependInstructions } from "./timeline/build/instructions";
import { extractToolActivity } from "./timeline/tool/extraction";
export function loadTranscript(
  db: Database,
  sessionId: string,
  history?: { position: number | null; token: string },
) {
  return runTransaction(db, () => {
    const control = readControlRecord(db, sessionId),
      transcriptRevision = readTranscriptRevisionRecord(db, sessionId),
      { messages, offset } = readMessages(db, sessionId, history ? history.position : 0),
      queue = transcriptInputRows(db, sessionId),
      events = transcriptEvents(db, sessionId),
      fileLinks = loadFileLinkSets(db, sessionId),
      reasoningTranslations = loadReasoningTranslations(db, sessionId),
      eventCursor = streamEventCursor(db);
    return {
      control,
      eventCursor,
      events,
      fileLinks,
      ...(history && { messageHistory: { offset, token: history.token } }),
      messages,
      queue,
      reasoningTranslations,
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
  return position === 0
    ? { messages: prependInstructions(messages, instructions), offset: 0 }
    : { messages, offset: position + (instructions.trim() ? 1 : 0) };
}
function toDisplayMessage(row: ReturnType<typeof transcriptMessageRows>[number]): DisplayMessage {
  const message = decodeMessage(row.messageJson, row.sourceId),
    role = messageRole(message),
    contentParts = message.type === "ai" ? messageContentParts(message) : undefined,
    tool = ToolMessage.isInstance(message)
      ? { callId: message.tool_call_id, output: toolOutputSnapshot(message) }
      : undefined,
    content = tool
      ? tool.output.parts.map(toolPartText).join("")
      : (contentParts?.join("") ?? contentToText(message.content)),
    copyContent = message.type === "ai" ? messageContentToText(message) : content;
  if (role === "tool" && !tool) {
    throw new Error(localize("application:transcript.toolMessageInvalid"));
  }
  return {
    id: row.id,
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
function messageRole(message: BaseMessage): DisplayMessage["role"] {
  if (message.type === "human") {
    return "user";
  }
  if (message.type === "ai") {
    return "assistant";
  }
  if (message.type === "tool") {
    return "tool";
  }
  throw new Error(
    localize("application:transcript.messageTypeUnsupported", { messageType: message.type }),
  );
}
export function modelTokenUsage(message: BaseMessage): DisplayMessage["usage"] {
  const usage = readReportedUsage(message);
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
