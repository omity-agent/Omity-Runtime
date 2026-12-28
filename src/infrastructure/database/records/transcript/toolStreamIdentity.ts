import type { Database } from "bun:sqlite";

import { and, eq, inArray } from "drizzle-orm";

import { localize } from "../../../../i18n/server";
import { events } from "../../schema";
import { cachedQuery, runTransaction, sessionDatabase } from "../../sqlite/connection";
import { touchSessionRecord } from "../session/metadata";
interface ToolStreamIdentity {
  messageId: string;
  partId: string;
}
export function findToolStreamIdentity(
  db: Database,
  sessionId: string,
  callId: string,
): ToolStreamIdentity | null {
  const identities = cachedQuery<ToolStreamIdentity>(
    db,
    `SELECT DISTINCT message_id AS messageId, part_id AS partId FROM events
     WHERE session_id = ? AND kind = 'tool_call_delta'
       AND json_type(payload_json, '$.idDelta') = 'text'
       AND json_extract(payload_json, '$.idDelta') = ?
     LIMIT 2`,
  ).all(sessionId, callId);
  if (identities.length > 1) {
    throw new Error(localize("database:transcript.formalCallStreamIdentityDuplicate", { callId }));
  }
  return identities[0] ?? null;
}
export function discardProvisionalInputs(
  db: Database,
  sessionId: string,
  messageId: string,
  partIds: string[],
) {
  if (partIds.length === 0) {
    return;
  }
  runTransaction(db, () => {
    const deleted = sessionDatabase(db)
      .delete(events)
      .where(
        and(
          eq(events.sessionId, sessionId),
          eq(events.messageId, messageId),
          eq(events.kind, "tool_call_delta"),
          inArray(events.partId, partIds),
        ),
      )
      .run();
    if (deleted.changes > 0) {
      touchSessionRecord(db, sessionId);
    }
  });
}
