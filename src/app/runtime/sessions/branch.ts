import type { Database } from "bun:sqlite";

import type { ForkPoint } from "../../../contracts/commands";
import {
  childPrefix,
  seedBranch,
} from "../../../infrastructure/database/records/execution/workflow/forks";
import { readForkPoint } from "../../../infrastructure/database/records/execution/workflow/resolveBoundary";
import { writeComposerDraftRecord } from "../../../infrastructure/database/records/session/composerDrafts";
import {
  createSessionRecord,
  readDefinitionRecord,
  readProfilesRecord,
  readWorkspaceRecord,
} from "../../../infrastructure/database/records/session/metadata";
import { hookUsage } from "../../../infrastructure/database/schema";
import { readTempKey } from "../../../infrastructure/database/session/folders";
import { sessionDatabase } from "../../../infrastructure/database/sqlite/connection";
type ChildPoint = ReturnType<typeof childPrefix> extends Map<string, infer Point> ? Point : never;
export function prepareBranch(
  db: Database,
  sourceId: string,
  targetId: string,
  point: ForkPoint | ChildPoint,
) {
  const boundary = "end" in point ? point : readForkPoint(db, sourceId, point),
    children = childPrefix(db, sourceId, boundary.end, targetId);
  return { boundary, children, sourceId, targetId };
}
export function forkConversation(
  db: Database,
  { sourceId, targetId, boundary }: ReturnType<typeof prepareBranch>,
) {
  const definition = readDefinitionRecord(db, sourceId),
    child = "logicalId" in boundary,
    delegation = child
      ? { callId: boundary.callId, logicalId: boundary.logicalId, parentId: boundary.parentId }
      : undefined,
    { usage } = boundary;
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
    child ? "running" : "pause",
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
  seedBranch(db, sourceId, targetId, boundary.end, child ? undefined : boundary);
}
