import { isEqual } from "es-toolkit";

import { inheritedControl } from "../../../domain/execution/lifecycle/playback";
import type { ToolResult } from "../../../domain/tools/contract";
import { localize } from "../../../i18n/server";
import type { AgentDatabase } from "../../../infrastructure/database/agentDatabase";
import {
  readCompletedReply,
  readTurnBoundary,
} from "../../../infrastructure/database/projections/turnResult";
import { readDefinitionRecord } from "../../../infrastructure/database/records/session/metadata";
import { writeSessionConfigurationRecord } from "../../../infrastructure/database/records/session/sessionConfiguration";
import { runTransaction } from "../../../infrastructure/database/sqlite/connection";
import type {
  DelegationContext,
  SubagentRequest,
} from "../../../infrastructure/toolbox/loadBuiltIns";
import type { ChildHosts } from "../../hosts";
import type { AppRegistry } from "../../registry";
import type { PendingTurns } from "./pendingTurns";
import { createSessionStorage, withReservedSession } from "./persistence";
export async function runSubagent(
  {
    database,
    registry,
    hosts,
    calls,
  }: {
    database: AgentDatabase;
    registry: AppRegistry;
    hosts: ChildHosts;
    calls: PendingTurns;
  },
  { id, prompt }: SubagentRequest,
  context: DelegationContext,
): Promise<ToolResult> {
  const { sessionId: parentId, callId, signal } = context,
    parent = registry.require(parentId),
    child = id ? registry.requireChild(parentId, id) : registry.childForCall(parentId, callId);
  if (
    child &&
    (calls.has(child.id) ||
      (child.callId !== callId && child.runStatus !== null && child.runStatus !== "paused"))
  ) {
    throw new Error(localize("toolbox:subagent.busy", { sessionId: child.logicalId! }));
  }
  const sessionId =
    child?.id ??
    (await withReservedSession(
      database,
      (target, tempKey, rollback) => {
        signal.throwIfAborted();
        const definition = childDefinition(database, context, registry.allocateChildId(parentId));
        createSessionStorage(
          database,
          target,
          tempKey,
          parent.workspace,
          parent.profiles,
          [],
          prompt,
          definition,
        );
        rollback.defer(() => database.deleteSession(target));
        registry.add(target);
        return Promise.resolve(target);
      },
      parent.tempKey,
    ));
  if (child && child.callId !== callId) {
    const definition = childDefinition(database, context, child.logicalId!),
      submit = () =>
        runTransaction(database.db, () => {
          signal.throwIfAborted();
          writeSessionConfigurationRecord(database.db, sessionId, parent.profiles, definition);
          database.appendUser(sessionId, prompt);
        });
    if (
      !isEqual(child.profiles, parent.profiles) ||
      !isEqual(readDefinitionRecord(database.db, sessionId).prefix.model, definition.prefix.model)
    ) {
      await hosts.withStoppedHost(sessionId, undefined, submit);
    } else {
      submit();
    }
  }
  signal.throwIfAborted();
  const target = registry.require(sessionId),
    logicalId = target.logicalId!,
    input = database.nextInput(sessionId),
    reply = input
      ? await calls.wait(target, input.runId, signal, () => {
          database.requestControl(sessionId, inheritedControl(database.control(parentId)));
          hosts.activate(sessionId, target.workspace);
        })
      : readCompletedReply(database.db, sessionId);
  return {
    content: `${logicalId}\n${reply}`,
    status: "success",
    subagent: { logicalId, ...readTurnBoundary(database.db, sessionId) },
  };
}
function childDefinition(
  database: AgentDatabase,
  { sessionId: parentId, callId, builtIns }: DelegationContext,
  logicalId: string,
) {
  const definition = readDefinitionRecord(database.db, parentId),
    { prefix } = definition;
  return {
    ...definition,
    delegation: { callId, logicalId, parentId },
    inheritedPromptCacheKey: undefined,
    prefix: {
      ...prefix,
      tools: {
        ...prefix.tools,
        externalOnly: true,
        tools: prefix.tools.tools.filter((tool) => !builtIns.has(tool.name)),
      },
    },
  };
}
