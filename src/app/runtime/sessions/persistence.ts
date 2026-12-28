import type { InitialMessagePair } from "../../../contracts/composition/submission";
import { claimShortId } from "../../../domain/session/shortId";
import type { SessionDefinition } from "../../../domain/session/snapshot";
import type { AgentDatabase } from "../../../infrastructure/database/agentDatabase";
import {
  releaseTempFolder,
  reserveTempFolder,
} from "../../../infrastructure/database/session/folders";
import { initializeConversation } from "../../../infrastructure/database/session/initialConversation";
import { runTransaction } from "../../../infrastructure/database/sqlite/connection";
import { initialHistory } from "../../initialState";
export function allocateSessionId(database: AgentDatabase) {
  return claimShortId((id) => !database.hasSession(id));
}
export async function withReservedSession<Result>(
  database: AgentDatabase,
  initialize: (
    sessionId: string,
    tempKey: string,
    rollback: AsyncDisposableStack,
  ) => Promise<Result>,
  parentKey?: string,
) {
  await using rollback = new AsyncDisposableStack();
  const sessionId = allocateSessionId(database),
    tempKey = reserveTempFolder(database.db, parentKey);
  rollback.defer(() => releaseTempFolder(database.db, tempKey));
  const result = await initialize(sessionId, tempKey, rollback);
  rollback.move();
  return result;
}
export function createSessionStorage(
  database: AgentDatabase,
  sessionId: string,
  tempKey: string,
  workspace: string,
  profiles: string[],
  history: InitialMessagePair[],
  message: string,
  definition: SessionDefinition,
) {
  runTransaction(
    database.db,
    () => {
      database.createSession(sessionId, workspace, profiles, definition, "running", tempKey);
      initializeConversation(database.db, sessionId, initialHistory(history), message);
    },
    "immediate",
  );
}
