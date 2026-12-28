import { resolve } from "node:path";

import type { ForkPoint } from "../../../contracts/commands";
import type { SessionSubmission } from "../../../contracts/composition/submission";
import { createSessionDefinition } from "../../../domain/session/snapshot";
import { normalizeWorkspacePath } from "../../../infrastructure/configuration/configuredPath";
import { resolveSessionPaths } from "../../../infrastructure/configuration/sessionPaths";
import {
  prioritizeSettingsProfile,
  type SettingsContext,
  settingsProfileNames,
} from "../../../infrastructure/configuration/settings/context";
import { userDataDirectory } from "../../../infrastructure/configuration/settings/environment";
import { loadSettings } from "../../../infrastructure/configuration/settings/load";
import type { AgentDatabase } from "../../../infrastructure/database/agentDatabase";
import {
  removeDatabaseDirectory,
  runTransaction,
} from "../../../infrastructure/database/sqlite/connection";
import { reserveDirectory } from "../../../infrastructure/exclusiveCreation";
import { snapshotMcpTools } from "../../../infrastructure/mcp/tools/sessionTools";
import { createSessionWithAttachments } from "../../attachments/session";
import { clearPreparationDraft } from "../../composition/draftStorage";
import type { AppRegistry } from "../../registry";
import type { AppMcp } from "../resources/toolPool";
import { prepareBranch } from "./branch";
import { deleteStoredSession, forkSessionStorage } from "./persistence";
export function provisionAppSession({
  baseContext,
  database,
  mcp,
  root,
  submission,
}: {
  baseContext: SettingsContext;
  database: AgentDatabase;
  mcp: AppMcp;
  root: string;
  submission: SessionSubmission;
}) {
  const settingsContext = prioritizeSettingsProfile(baseContext, submission.profile),
    profiles = settingsProfileNames(settingsContext),
    workspace = normalizeWorkspacePath(submission.workspace, root);
  return withReservedSession(async (sessionId, rollback) => {
    const { builtInOverrides, hookOverrides, mcpOverrides, model, promptSelection } = submission,
      configured = loadSettings(root, {
        cwd: workspace,
        prompt: { kind: "submission", selection: promptSelection },
        sessionId,
        settingsContext,
      }),
      settings = {
        ...configured,
        model: {
          ...configured.model,
          model: model ?? configured.model.model,
          reasoning_effort:
            (submission.reasoningEffort ?? configured.model.reasoning_effort) || undefined,
          verbosity: (submission.verbosity ?? configured.model.verbosity) || undefined,
        },
      },
      tools = await mcp.createSession(sessionId, profiles, workspace, {
        builtInOverrides,
        serverOverrides: mcpOverrides,
      });
    rollback.defer(() => mcp.discardSession(sessionId));
    const definition = createSessionDefinition(
      settings,
      snapshotMcpTools(
        tools,
        { cwd: workspace, session: resolveSessionPaths(sessionId).dir },
        mcpOverrides,
      ),
      { hooks: hookOverrides, promptSelection },
    );
    await createSessionWithAttachments({
      attachments: submission.attachments,
      database,
      definition,
      history: submission.history,
      message: submission.message,
      profiles,
      sessionId,
      settings,
      workspace,
    });
    rollback.defer(() => deleteStoredSession(database, sessionId));
    if (submission.draftRevision !== undefined) {
      clearPreparationDraft(database.db, submission.draftRevision);
    }
    return { sessionId, workspace };
  });
}
export async function materializeAppFork(
  database: AgentDatabase,
  registry: AppRegistry,
  sourceId: string,
  point: ForkPoint,
  pauseSource: () => Promise<unknown>,
) {
  await using rollback = new AsyncDisposableStack();
  const reserve = () => reserveSession(rollback),
    branches = [prepareBranch(database.db, sourceId, await reserve(), point)];
  for (const branch of branches) {
    for (const child of branch.children.values()) {
      const source = registry.requireChild(branch.sourceId, child.logicalId);
      branches.push(prepareBranch(database.db, source.id, await reserve(), child));
    }
  }
  runTransaction(
    database.db,
    () => {
      for (const branch of branches) {
        forkSessionStorage(database, branch);
      }
    },
    "immediate",
  );
  for (const { targetId } of branches) {
    rollback.defer(() => database.deleteSession(targetId));
  }
  await pauseSource();
  rollback.move();
  return branches.map((branch) => branch.targetId);
}
export async function withReservedSession<Result>(
  initialize: (sessionId: string, rollback: AsyncDisposableStack) => Promise<Result>,
) {
  await using rollback = new AsyncDisposableStack();
  const sessionId = await reserveSession(rollback),
    result = await initialize(sessionId, rollback);
  rollback.move();
  return result;
}
async function reserveSession(rollback: AsyncDisposableStack) {
  const sessionId = await reserveDirectory(resolve(userDataDirectory(), "sessions"));
  rollback.defer(() => removeDatabaseDirectory(resolveSessionPaths(sessionId).dir));
  return sessionId;
}
