import type { ForkPoint } from "../../../contracts/commands";
import type { SessionSubmission } from "../../../contracts/composition/submission";
import { createSessionDefinition } from "../../../domain/session/snapshot";
import { normalizeWorkspacePath } from "../../../infrastructure/configuration/configuredPath";
import {
  prioritizeSettingsProfile,
  type SettingsContext,
  settingsProfileNames,
} from "../../../infrastructure/configuration/settings/context";
import { loadSettings } from "../../../infrastructure/configuration/settings/load";
import type { AgentDatabase } from "../../../infrastructure/database/agentDatabase";
import { runTransaction } from "../../../infrastructure/database/sqlite/connection";
import { snapshotMcpTools } from "../../../infrastructure/mcp/tools/sessionTools";
import { createSessionWithAttachments } from "../../attachments/session";
import { clearPreparationDraft } from "../../composition/draftStorage";
import type { AppRegistry } from "../../registry";
import type { AppMcp } from "../resources/toolPool";
import { forkConversation, prepareBranch } from "./branch";
import { allocateSessionId, withReservedSession } from "./persistence";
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
  return withReservedSession(database, async (sessionId, tempKey, rollback) => {
    const { builtInOverrides, hookOverrides, mcpOverrides, model, promptSelection } = submission,
      configured = loadSettings(root, {
        cwd: workspace,
        prompt: { kind: "submission", selection: promptSelection },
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
      snapshotMcpTools(tools, { cwd: workspace }, mcpOverrides),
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
      tempKey,
      workspace,
    });
    rollback.defer(() => database.deleteSession(sessionId));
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
  const ids = runTransaction(
    database.db,
    () => {
      const branches = [prepareBranch(database.db, sourceId, allocateSessionId(database), point)];
      for (const branch of branches) {
        forkConversation(database.db, branch);
        for (const child of branch.children.values()) {
          const source = registry.requireChild(branch.sourceId, child.logicalId);
          branches.push(prepareBranch(database.db, source.id, allocateSessionId(database), child));
        }
      }
      return branches.map(({ targetId }) => targetId);
    },
    "immediate",
  );
  for (const id of ids) {
    rollback.defer(() => database.deleteSession(id));
  }
  await pauseSource();
  rollback.move();
  return ids;
}
