import type { Database } from "bun:sqlite";

import { and, asc, eq, inArray, or } from "drizzle-orm";

import { type ConversationMessage } from "../../../../domain/conversation/messages";
import { toolOutputSnapshot } from "../../../../domain/tools/snapshots";
import { localize } from "../../../../i18n/server";
import { activeStreams } from "../../schema";
import { sessionDatabase } from "../../sqlite/connection";
import { appendDelta } from "./journal";
interface TrackedToolCall {
  callId: string;
  finished: boolean;
  messageId: string;
  partId: string;
  inputId: number;
}
export function finishToolStreams(
  db: Database,
  sessionId: string,
  messages: ConversationMessage[],
) {
  const tools = new Map(
      messages.flatMap((message) =>
        message?.role === "tool" ? [[message.toolCallId, message] as const] : [],
      ),
    ),
    completed = loadTrackedTools(db, sessionId).flatMap((call) => {
      const output = tools.get(call.callId);
      return output ? [{ call, output }] : [];
    });
  for (const { call, output } of completed) {
    if (!call.finished) {
      appendDelta(db, sessionId, {
        inputId: call.inputId,
        kind: "tool_finished",
        messageId: call.messageId,
        partId: call.partId,
        value: { callId: call.callId, output: toolOutputSnapshot(output) },
      });
    }
  }
  const orm = sessionDatabase(db),
    deleted = orm
      .delete(activeStreams)
      .where(
        and(
          eq(activeStreams.sessionId, sessionId),
          or(
            inArray(activeStreams.kind, ["assistant_reasoning_delta", "assistant_text_delta"]),
            ...completed.map(({ call }) =>
              and(
                eq(activeStreams.messageId, call.messageId),
                eq(activeStreams.partId, call.partId),
              ),
            ),
          ),
        ),
      )
      .run().changes;
  return deleted > 0;
}
function loadTrackedTools(db: Database, sessionId: string) {
  const rows = sessionDatabase(db)
      .select()
      .from(activeStreams)
      .where(
        and(
          eq(activeStreams.sessionId, sessionId),
          inArray(activeStreams.kind, ["tool_started", "tool_finished"]),
        ),
      )
      .orderBy(asc(activeStreams.id))
      .all(),
    tracked = new Map<string, TrackedToolCall>();
  for (const row of rows) {
    const { callId } = row;
    if (typeof callId !== "string") {
      throw new TypeError(
        localize("database:transcript.toolEventCallIdMissing", {
          eventKind: row.kind,
        }),
      );
    }
    tracked.set(callId, {
      callId,
      finished: row.kind === "tool_finished",
      inputId: row.inputId,
      messageId: row.messageId,
      partId: row.partId,
    });
  }
  return [...tracked.values()];
}
