import type { Database } from "bun:sqlite";

import { and, eq, isNull } from "drizzle-orm";

import type { AssistantMessage } from "../../../../../domain/conversation/messages";
import type { Transition } from "../../../../../domain/execution/cursor";
import { localize } from "../../../../../i18n/server";
import { childTurns, forkAnchors, messages, runReplies } from "../../../schema";
import { sessionDatabase } from "../../../sqlite/connection";
import { touchSessionRecord } from "../../session/metadata";
import { nextPosition, storeMessage } from "../../transcript/messages/history";
import { finishToolStreams } from "../../transcript/toolCompletion";
import { readHookUsage } from "../hookUsage";
import { saveProgress } from "../runs/progress";
import { clearCompletedCancellations } from "../toolCancellations";

export function commitProjection(
  db: Database,
  sessionId: string,
  runId: number,
  version: number,
  transition: Transition,
) {
  const { next, messages: updates, completedRequestId } = transition;
  if (updates?.length) {
    const position = nextPosition(db, sessionId);
    for (const [offset, message] of updates.entries()) {
      const id = storeMessage(db, sessionId, message, position + offset);
      if (message.role === "tool" && message.subagent) {
        sessionDatabase(db)
          .insert(childTurns)
          .values({ messageId: id, callId: message.toolCallId, point: message.subagent })
          .run();
      }
      if (message.role === "assistant") {
        openBoundary(db, sessionId, id, position + offset, message, next);
      }
    }
    const start = completedRequestId
      ? closeBoundary(db, sessionId, completedRequestId, position + updates.length, next)
      : position;
    finishToolStreams(db, sessionId, updates);
    clearCompletedCancellations(db, sessionId, updates);
    touchSessionRecord(db, sessionId, start);
  }
  if (next.kind === "done") {
    sessionDatabase(db)
      .insert(runReplies)
      .values({ runId, reply: next.reply, end: nextPosition(db, sessionId) })
      .run();
  }
  saveProgress(db, sessionId, { next, runId, version });
}
function openBoundary(
  db: Database,
  sessionId: string,
  messageId: number,
  position: number,
  response: AssistantMessage,
  next: Transition["next"],
) {
  const local = next.kind === "tools" || next.kind === "hook",
    hosted = response.content.filter((part) => part.type === "tool-call" && part.providerExecuted);
  if (!local && !hosted.length) return;
  const results = new Set(
      response.content.flatMap((part) => (part.type === "tool-result" ? [part.toolCallId] : [])),
    ),
    ready = hosted.every((part) => part.type === "tool-call" && results.has(part.toolCallId));
  sessionDatabase(db)
    .insert(forkAnchors)
    .values({
      messageId,
      usage: readHookUsage(db, sessionId),
      before: local ? next : null,
      after: !local && ready ? next : null,
      end: !local && ready ? position + 1 : null,
      hostedComplete: ready,
    })
    .run();
}
function closeBoundary(
  db: Database,
  sessionId: string,
  sourceId: string,
  end: number,
  next: Transition["next"],
) {
  const orm = sessionDatabase(db),
    row = orm
      .select({ id: messages.id, position: messages.position, ready: forkAnchors.hostedComplete })
      .from(messages)
      .innerJoin(forkAnchors, eq(forkAnchors.messageId, messages.id))
      .where(
        and(
          eq(messages.sessionId, sessionId),
          eq(messages.sourceId, sourceId),
          isNull(forkAnchors.end),
        ),
      )
      .get();
  if (row?.position == null) throw new Error(localize("database:execution.progressConflict"));
  if (row.ready)
    orm
      .update(forkAnchors)
      .set({ end, after: next })
      .where(eq(forkAnchors.messageId, row.id))
      .run();
  return row.position;
}
