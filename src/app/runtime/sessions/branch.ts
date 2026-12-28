import type { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";

import { and, eq, lt, sql } from "drizzle-orm";

import { forkMaterializationBody, type ForkPoint } from "../../../contracts/commands";
import { completedBatchLength } from "../../../contracts/transcript/batchBoundary";
import {
  inputMessageId,
  localCalls,
  type ToolMessage,
} from "../../../domain/conversation/messages";
import { DomainError } from "../../../failures/domain";
import { localize } from "../../../i18n/server";
import { readHookUsage } from "../../../infrastructure/database/records/execution/hookUsage";
import { createRunRecord } from "../../../infrastructure/database/records/execution/runs/mutations";
import { writeComposerDraftRecord } from "../../../infrastructure/database/records/session/composerDrafts";
import {
  createSessionRecord,
  readDefinitionRecord,
  readProfilesRecord,
  readWorkspaceRecord,
  touchSessionRecord,
} from "../../../infrastructure/database/records/session/metadata";
import { storeMessage } from "../../../infrastructure/database/records/transcript/messages/history";
import { decodeMessage } from "../../../infrastructure/database/records/transcript/messages/serialization";
import { hookUsage, inputs, messages } from "../../../infrastructure/database/schema";
import { readTempKey } from "../../../infrastructure/database/session/folders";
import { sessionDatabase } from "../../../infrastructure/database/sqlite/connection";
import { extractToolActivity } from "../../transcript/toolActivity";
const messageJson = sql<string>`${messages.message}`;
type ChildPoint = NonNullable<ToolMessage["subagent"]> & { parentId: string; callId: string };
export function prepareBranch(
  db: Database,
  sourceId: string,
  targetId: string,
  point: ForkPoint | ChildPoint,
) {
  const boundary = "end" in point ? point : readForkPoint(db, sourceId, point),
    history = historyPrefix(db, sourceId, boundary.end);
  if (history.length !== boundary.end) {
    throw new DomainError("FORK_POINT_INVALID", localize("application:fork.batchIncomplete"));
  }
  if ("batch" in boundary && boundary.batch) {
    const length = completedBatchLength(boundary.batch, (offset) => {
      const result = history[boundary.start + offset]?.message;
      return result?.role === "tool" ? result.toolCallId : undefined;
    });
    if (length === undefined || boundary.start + length !== boundary.end) {
      throw new DomainError("FORK_POINT_INVALID", localize("application:fork.batchIncomplete"));
    }
  }
  const children = new Map<string, ChildPoint>();
  for (const { message } of history) {
    if (message.role === "tool" && message.subagent) {
      children.set(message.subagent.logicalId, {
        ...message.subagent,
        callId: message.toolCallId,
        parentId: targetId,
      });
    }
  }
  return { boundary, children, history, sourceId, targetId };
}
export function forkConversation(
  db: Database,
  { sourceId, targetId, history, boundary }: ReturnType<typeof prepareBranch>,
) {
  const definition = readDefinitionRecord(db, sourceId),
    child = "logicalId" in boundary,
    delegation = child
      ? { callId: boundary.callId, logicalId: boundary.logicalId, parentId: boundary.parentId }
      : undefined,
    usage = child ? boundary.usage : readHookUsage(db, sourceId);
  createSessionRecord(
    db,
    targetId,
    readWorkspaceRecord(db, sourceId),
    readProfilesRecord(db, sourceId),
    {
      ...definition,
      delegation,
      inheritedPromptCacheKey: definition.inheritedPromptCacheKey ?? sourceId,
    },
    "pause",
    readTempKey(db, sourceId),
  );
  if (usage.length > 0) {
    sessionDatabase(db)
      .insert(hookUsage)
      .values(usage.map(({ hookId, usedCount }) => ({ hookId, sessionId: targetId, usedCount })))
      .run();
  }
  if (!child) {
    writeComposerDraftRecord(db, targetId, boundary.content, 0);
  }
  seedBranch(db, targetId, history, child ? "done" : "paused");
}
function historyPrefix(db: Database, sourceSessionId: string, end: number) {
  return sessionDatabase(db)
    .select({ createdAt: messages.createdAt, messageJson, sourceId: messages.sourceId })
    .from(messages)
    .where(and(eq(messages.sessionId, sourceSessionId), lt(messages.position, end)))
    .orderBy(messages.position)
    .all()
    .map((row) => ({
      createdAt: row.createdAt,
      message: decodeMessage(row.messageJson, row.sourceId),
    }));
}
function readForkPoint(db: Database, sessionId: string, { messageId, side }: ForkPoint) {
  if (!forkMaterializationBody.shape.messageId.safeParse(messageId).success) {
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
  if (message.role === "user" && side === "before") {
    return { content: message.content, end: row.position };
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
  history: ReturnType<typeof historyPrefix>,
  status: "done" | "paused",
) {
  const lastUserIndex = history.findLastIndex(({ message }) => message.role === "user"),
    lastUser = history[lastUserIndex]?.message;
  if (lastUser?.role !== "user") {
    throw new Error(localize("application:fork.userInputMissing"));
  }
  const runId = createRunRecord(db, sessionId, status),
    inputId = sessionDatabase(db)
      .insert(inputs)
      .values({
        content: lastUser.content,
        delivery: "consumed",
        ordinal: 0,
        runId,
        sessionId,
      })
      .returning({ id: inputs.id })
      .get().id;
  for (const [position, { createdAt, message }] of history.entries()) {
    const continuation = position === lastUserIndex,
      id = continuation ? inputMessageId(sessionId, inputId) : randomUUID();
    storeMessage(
      db,
      sessionId,
      { ...message, id },
      position,
      continuation ? inputId : undefined,
      createdAt,
    );
  }
  touchSessionRecord(db, sessionId, 0);
}
