import { eq, sql } from "drizzle-orm";
import { isEqual } from "es-toolkit";

import { messageContentToText } from "../../../domain/conversation/content";
import type { ToolResult } from "../../../domain/tools/contract";
import { localize } from "../../../i18n/server";
import type { AgentDatabase } from "../../../infrastructure/database/agentDatabase";
import { readHookUsage } from "../../../infrastructure/database/records/execution/hookUsage";
import { readDefinitionRecord } from "../../../infrastructure/database/records/session/metadata";
import { writeSessionConfigurationRecord } from "../../../infrastructure/database/records/session/sessionConfiguration";
import { messages } from "../../../infrastructure/database/schema";
import {
  runTransaction,
  sessionDatabase,
} from "../../../infrastructure/database/sqlite/connection";
import type {
  DelegationContext,
  SubagentRequest,
} from "../../../infrastructure/toolbox/loadBuiltIns";
import type { SessionLifecycle } from "./lifecycle";
import { createSessionStorage, withReservedSession } from "./persistence";
export async function runSubagent(
  sessions: SessionLifecycle,
  { id, prompt }: SubagentRequest,
  context: DelegationContext,
): Promise<ToolResult> {
  const { database, registry, hosts, views } = sessions,
    { sessionId: parentId, callId, signal } = context,
    parent = registry.require(parentId),
    child = id ? registry.requireChild(parentId, id) : registry.childForCall(parentId, callId);
  if (
    child &&
    (views.isWaiting(child.id) ||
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
        views.add(target, false);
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
  const logicalId = registry.require(sessionId).logicalId!;
  if (!database.nextInput(sessionId)) {
    const last = database.history(sessionId).findLast((message) => message.role === "assistant");
    if (!last) {
      throw new Error(localize("runtime:run.finalTextMissing"));
    }
    return completedTurn(database, sessionId, logicalId, messageContentToText(last));
  }
  const paused = database.control(parentId) === "pause";
  database.setControl(sessionId, paused ? "pause" : "running");
  sessions.start(sessionId);
  views.refresh(sessionId);
  const completion = views.waitForCompletion(sessionId, signal);
  if (paused) {
    views.publishActivity(parentId);
  }
  return completedTurn(database, sessionId, logicalId, await completion);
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
function completedTurn(
  database: AgentDatabase,
  sessionId: string,
  logicalId: string,
  reply: string,
): ToolResult {
  const orm = sessionDatabase(database.db),
    { end } = orm
      .select({ end: sql`max(${messages.position})+1`.mapWith(Number) })
      .from(messages)
      .where(eq(messages.sessionId, sessionId))
      .get()!,
    usage = readHookUsage(database.db, sessionId);
  return {
    content: `${logicalId}\n${reply}`,
    status: "success",
    subagent: { end, logicalId, usage },
  };
}
