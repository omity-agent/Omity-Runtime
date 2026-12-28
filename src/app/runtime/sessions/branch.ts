import type { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";

import { and, eq, lt, sql } from "drizzle-orm";

import type { ForkPoint } from "../../../contracts/commands";
import { completedBatchLength } from "../../../contracts/transcript/batchBoundary";
import { contentToText } from "../../../domain/conversation/content";
import { inputMessageId, localCalls } from "../../../domain/conversation/messages";
import { DomainError } from "../../../failures/domain";
import { localize } from "../../../i18n/server";
import { copyHookUsage } from "../../../infrastructure/database/records/execution/hookUsage";
import { createRunRecord } from "../../../infrastructure/database/records/execution/runs/mutations";
import { writeComposerDraftRecord } from "../../../infrastructure/database/records/session/composerDrafts";
import {
  createSessionRecord,
  readDefinitionRecord,
  touchSessionRecord,
} from "../../../infrastructure/database/records/session/metadata";
import { storeMessage } from "../../../infrastructure/database/records/transcript/messages/history";
import { decodeMessage } from "../../../infrastructure/database/records/transcript/messages/serialization";
import { inputs, messages } from "../../../infrastructure/database/schema";
import { sessionDatabase } from "../../../infrastructure/database/sqlite/connection";
import { extractToolActivity } from "../../transcript/toolActivity";
const messageJson = sql<string>`${messages.message}`;
export function forkConversation(
  db: Database,
  {
    point,
    profiles,
    sourceSessionId,
    targetSessionId,
    workspace,
  }: {
    point: ForkPoint;
    profiles: string[];
    sourceSessionId: string;
    targetSessionId: string;
    workspace: string;
  },
) {
  const orm = sessionDatabase(db),
    definition = readDefinitionRecord(db, sourceSessionId),
    boundary = readForkPoint(db, sourceSessionId, point),
    history = orm
      .select({ createdAt: messages.createdAt, messageJson, sourceId: messages.sourceId })
      .from(messages)
      .where(and(eq(messages.sessionId, sourceSessionId), lt(messages.position, boundary.end)))
      .orderBy(messages.position)
      .all()
      .map((row) => ({
        createdAt: row.createdAt,
        message: decodeMessage(row.messageJson, row.sourceId),
      }));
  if (boundary.batch) {
    const length = completedBatchLength(boundary.batch, (offset) => {
      const result = history[boundary.start + offset]?.message;
      return result && result?.role === "tool" ? result.toolCallId : undefined;
    });
    if (length === undefined || boundary.start + length !== boundary.end) {
      throw new DomainError("FORK_POINT_INVALID", localize("application:fork.batchIncomplete"));
    }
  }
  createSessionRecord(
    db,
    targetSessionId,
    workspace,
    profiles,
    {
      ...definition,
      inheritedPromptCacheKey: definition.inheritedPromptCacheKey ?? sourceSessionId,
    },
    "pause",
  );
  const userMessages = seedBranch(db, targetSessionId, history);
  copyHookUsage(db, sourceSessionId, targetSessionId);
  writeComposerDraftRecord(db, targetSessionId, boundary.content, 0);
  return userMessages;
}
function readForkPoint(db: Database, sessionId: string, { messageId, side }: ForkPoint) {
  if (!Number.isSafeInteger(messageId) || messageId <= 0) {
    throw new Error(
      localize("application:fork.messageIdInvalid", { messageId: messageId.toString() }),
    );
  }
  const row = sessionDatabase(db)
    .select({ messageJson, position: messages.position, sourceId: messages.sourceId })
    .from(messages)
    .where(and(eq(messages.sessionId, sessionId), eq(messages.id, messageId)))
    .get();
  if (row?.position == null) {
    throw new DomainError(
      "FORK_MESSAGE_NOT_FOUND",
      localize("application:fork.messageMissing", { messageId: messageId.toString() }),
    );
  }
  const message = decodeMessage(row.messageJson, row.sourceId);
  if (message?.role === "user" && side === "before") {
    return { content: contentToText(message.content), end: row.position };
  }
  const activity = extractToolActivity(message);
  if (message.role !== "assistant" || activity.toolCalls.length === 0) {
    throw new DomainError("FORK_POINT_INVALID", localize("application:fork.invalidTarget"));
  }
  if (side === "before") {
    if (localCalls(message).length === 0) {
      throw new DomainError("FORK_POINT_INVALID", localize("application:fork.invalidTarget"));
    }
    return { content: "", end: row.position + 1 };
  }
  return {
    batch: activity,
    content: "",
    end: row.position + 1 + localCalls(message).length,
    start: row.position,
  };
}
function seedBranch(
  db: Database,
  sessionId: string,
  history: { createdAt: number; message: ReturnType<typeof decodeMessage> }[],
) {
  const lastUserIndex = history.findLastIndex(({ message }) => message?.role === "user"),
    lastUser = history[lastUserIndex]?.message;
  if (!lastUser) {
    throw new Error(localize("application:fork.userInputMissing"));
  }
  const runId = createRunRecord(db, sessionId, "paused"),
    inputId = sessionDatabase(db)
      .insert(inputs)
      .values({
        content: contentToText(lastUser.content),
        delivery: "consumed",
        ordinal: 0,
        runId,
        sessionId,
      })
      .returning({ id: inputs.id })
      .get().id,
    userMessages: string[] = [];
  for (const [position, { createdAt, message }] of history.entries()) {
    const continuation = position === lastUserIndex;
    message.id = continuation ? inputMessageId(sessionId, inputId) : randomUUID();
    storeMessage(db, sessionId, message, position, continuation ? inputId : undefined, createdAt);
    if (message?.role === "user") {
      userMessages.push(contentToText(message.content));
    }
  }
  touchSessionRecord(db, sessionId, 0);
  return userMessages;
}
