import type { Database } from "bun:sqlite";

import { and, eq, isNull } from "drizzle-orm";

import { projectTransition } from "../../../../../domain/execution/workflow/anchors";
import type { Transition } from "../../../../../domain/execution/workflow/transitions";
import { localize } from "../../../../../i18n/server";
import { childTurns, forkAnchors, messages, runReplies } from "../../../schema";
import { sessionDatabase } from "../../../sqlite/connection";
import { touchSessionRecord } from "../../session/metadata";
import { nextPosition, storeMessage } from "../../transcript/messages/history";
import { finishToolStreams } from "../../transcript/toolCompletion";
import { readHookUsage } from "../hookUsage";
import { consumeInputBatch } from "../queue/admission";
import { clearCompletedCancellations } from "../toolCancellations";

export function commitProjection(
  db: Database,
  sessionId: string,
  runId: number,
  transition: Transition,
) {
  if (transition.inputs) {
    consumeInputBatch(db, sessionId, transition.inputs);
    return;
  }
  const orm = sessionDatabase(db),
    start = nextPosition(db, sessionId),
    { entries, close, reply } = projectTransition(transition, start);
  for (const { position, message, child, anchor } of entries) {
    const messageId = storeMessage(db, sessionId, message, position);
    if (child)
      orm
        .insert(childTurns)
        .values({ messageId, ...child })
        .run();
    if (anchor)
      orm
        .insert(forkAnchors)
        .values({ messageId, usage: readHookUsage(db, sessionId), ...anchor })
        .run();
  }
  if (transition.messages?.length) {
    const changed = close ? closeBoundary(db, sessionId, close) : start;
    finishToolStreams(db, sessionId, transition.messages);
    clearCompletedCancellations(db, sessionId, transition.messages);
    touchSessionRecord(db, sessionId, changed);
  }
  if (reply)
    orm
      .insert(runReplies)
      .values({ runId, ...reply })
      .run();
}
function closeBoundary(
  db: Database,
  sessionId: string,
  { sourceId, end, after }: NonNullable<ReturnType<typeof projectTransition>["close"]>,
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
    orm.update(forkAnchors).set({ end, after }).where(eq(forkAnchors.messageId, row.id)).run();
  return row.position;
}
