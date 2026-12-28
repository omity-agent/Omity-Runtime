import type { Database } from "bun:sqlite";

import { and, desc, eq, inArray } from "drizzle-orm";

import { type ConversationMessage } from "../../../../domain/conversation/messages";
import { cancellationText, providerOutputSnapshot } from "../../../../domain/tools/snapshots";
import { toolNotRunning } from "../../../../failures/rejections";
import { activeStreams, inputs, runs, toolCancellations } from "../../schema";
import { runTransaction, sessionDatabase } from "../../sqlite/connection";
import { touchSessionRecord } from "../session/metadata";
import { insertStreamEvent } from "../transcript/streamEvents";
export function requestToolCancellation(db: Database, sessionId: string, callId: string) {
  return runTransaction(
    db,
    () => readToolCancellation(db, sessionId, callId) ?? persistCancellation(db, sessionId, callId),
  );
}
function persistCancellation(db: Database, sessionId: string, callId: string) {
  const orm = sessionDatabase(db),
    cancellable = orm
      .select({
        inputId: activeStreams.inputId,
        kind: activeStreams.kind,
        messageId: activeStreams.messageId,
        partId: activeStreams.partId,
        status: runs.status,
      })
      .from(activeStreams)
      .innerJoin(inputs, eq(inputs.id, activeStreams.inputId))
      .innerJoin(runs, eq(runs.id, inputs.runId))
      .where(
        and(
          eq(activeStreams.sessionId, sessionId),
          inArray(activeStreams.kind, ["tool_call_delta", "tool_started", "tool_finished"]),
          inArray(runs.status, ["running", "paused"]),
          eq(activeStreams.callId, callId),
        ),
      )
      .orderBy(desc(activeStreams.id))
      .get();
  if (cancellable?.kind === undefined || cancellable.kind === "tool_finished") {
    throw toolNotRunning(callId);
  }
  const requestedAt = Date.now();
  orm.insert(toolCancellations).values({ callId, requestedAt, sessionId }).run();
  if (cancellable.kind === "tool_call_delta" && cancellable.status === "paused") {
    insertStreamEvent(db, sessionId, {
      inputId: cancellable.inputId,
      kind: "tool_finished",
      messageId: cancellable.messageId,
      partId: cancellable.partId,
      value: { callId, output: providerOutputSnapshot(cancellationText()) },
    });
  }
  touchSessionRecord(db, sessionId);
  return requestedAt;
}
export function readToolCancellation(db: Database, sessionId: string, callId: string) {
  return sessionDatabase(db)
    .select({ requestedAt: toolCancellations.requestedAt })
    .from(toolCancellations)
    .where(and(eq(toolCancellations.sessionId, sessionId), eq(toolCancellations.callId, callId)))
    .get()?.requestedAt;
}
export function clearCompletedCancellations(
  db: Database,
  sessionId: string,
  messages: ConversationMessage[],
) {
  const completed = messages
    .filter((message) => message?.role === "tool")
    .map((message) => message.toolCallId);
  if (completed.length === 0) {
    return;
  }
  sessionDatabase(db)
    .delete(toolCancellations)
    .where(
      and(eq(toolCancellations.sessionId, sessionId), inArray(toolCancellations.callId, completed)),
    )
    .run();
}
