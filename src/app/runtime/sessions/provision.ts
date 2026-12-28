import { resolve } from "node:path";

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
import { removeDatabaseDirectory } from "../../../infrastructure/database/sqlite/connection";
import { reserveDirectory } from "../../../infrastructure/exclusiveCreation";
import { snapshotMcpTools } from "../../../infrastructure/mcp/tools/sessionTools";
import { createSessionWithAttachments } from "../../attachments/session";
import { clearPreparationDraft } from "../../composition/draftStorage";
import type { AppMcp } from "../resources/toolPool";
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
export function materializeAppFork(
  database: AgentDatabase,
  {
    pauseSource,
    ...source
  }: Omit<Parameters<typeof forkSessionStorage>[1], "targetSessionId"> & {
    pauseSource: () => Promise<unknown>;
  },
) {
  return withReservedSession(async (targetSessionId, rollback) => {
    forkSessionStorage(database, { ...source, targetSessionId });
    rollback.defer(() => deleteStoredSession(database, targetSessionId));
    await pauseSource();
    return targetSessionId;
  });
}
async function withReservedSession<Result>(
  initialize: (sessionId: string, rollback: AsyncDisposableStack) => Promise<Result>,
) {
  await using rollback = new AsyncDisposableStack();
  const sessionId = await reserveDirectory(resolve(userDataDirectory(), "sessions"));
  rollback.defer(() => removeDatabaseDirectory(resolveSessionPaths(sessionId).dir));
  const result = await initialize(sessionId, rollback);
  rollback.move();
  return result;
}
