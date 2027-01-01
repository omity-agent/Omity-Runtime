import type { Database } from "bun:sqlite";

import { and, eq, sql } from "drizzle-orm";

import { forkMaterializationBody, type ForkPoint } from "../../../../../contracts/commands";
import { type RunCursor, runCursorSchema } from "../../../../../domain/execution/cursor";
import { DomainError } from "../../../../../failures/domain";
import { localize } from "../../../../../i18n/server";
import { forkAnchors, messages } from "../../../schema";
import { sessionDatabase } from "../../../sqlite/connection";
import { nextPosition } from "../../transcript/messages/history";
import { readHookUsage } from "../hookUsage";
import { pendingInputRows } from "../queue/workItems";
import { readProgress } from "../runs/progress";

export interface BranchContinuation {
  next: RunCursor;
  pending: string[];
}

interface ForkBoundary extends BranchContinuation {
  content: string;
  end: number;
  usage: ReturnType<typeof readHookUsage>;
}

export function readForkPoint(db: Database, sessionId: string, point: ForkPoint): ForkBoundary {
  const { side } = point,
    queued = "inputId" in point,
    messageId = queued ? point.inputId : point.messageId;
  if (!forkMaterializationBody.safeParse(point).success) {
    throw new Error(
      localize("application:fork.messageIdInvalid", { messageId: messageId.toString() }),
    );
  }
  if (queued) {
    const pending = pendingInputRows(db, sessionId),
      index = pending.findIndex((item) => item.id === point.inputId),
      input = pending[index];
    if (input) {
      const cursor = readProgress(db, input.runId)?.action;
      return {
        content: input.content,
        end: nextPosition(db, sessionId),
        next: cursor && cursor.kind !== "done" ? cursor : { kind: "model" },
        pending: pending.slice(0, index).map((item) => item.content),
        usage: readHookUsage(db, sessionId),
      };
    }
  }
  const row = sessionDatabase(db)
    .select({
      anchor: forkAnchors,
      position: messages.position,
      draft: sql<
        string | null
      >`CASE WHEN json_extract(${messages.message},'$.role')='user' THEN json_extract(${messages.message},'$.content') END`,
    })
    .from(messages)
    .leftJoin(forkAnchors, eq(forkAnchors.messageId, messages.id))
    .where(
      and(
        eq(messages.sessionId, sessionId),
        eq(queued ? messages.inputId : messages.id, messageId),
      ),
    )
    .get();
  if (row?.position == null) {
    throw new DomainError(
      "FORK_MESSAGE_NOT_FOUND",
      localize("application:fork.messageMissing", { messageId: messageId.toString() }),
    );
  }
  const { position, anchor, draft } = row;
  if (!anchor || (draft !== null && side !== "before") || (side === "before" && !anchor.before)) {
    throw new DomainError("FORK_POINT_INVALID", localize("application:fork.invalidTarget"));
  }
  const end = side === "before" ? position + Number(draft === null) : anchor.end;
  if (end === null)
    throw new DomainError("FORK_POINT_INVALID", localize("application:fork.batchIncomplete"));
  return {
    content: draft ?? "",
    end,
    next: runCursorSchema.parse(anchor[side]),
    pending: [],
    usage: anchor.usage,
  };
}
