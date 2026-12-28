import {
  AIMessage,
  type BaseMessage,
  mapStoredMessageToChatMessage,
  type StoredMessage,
  type ToolCall,
} from "@langchain/core/messages";

import { localize } from "../i18n/server";
import type { HookWhen } from "../types";
export interface AgentHookPlan {
  hookIndex: number;
  kind: "agent";
  sourceIndex: number;
  sources: string[];
  when: HookWhen;
}
export interface ToolHookPlan {
  hookIndex: number;
  kind: "tools";
  original: string | StoredMessage;
  parallel: boolean;
  replaceMessageId?: string;
  responseEmitted: boolean;
  stage: "before" | "original" | "after";
  toolIndex: number;
}
export type HookPlan = AgentHookPlan | ToolHookPlan;
export function agentPlan(when: HookWhen, sources: string[]): AgentHookPlan {
  return { hookIndex: 0, kind: "agent", sourceIndex: 0, sources, when };
}
export function toolPlan(message: AIMessage, parallel: boolean): ToolHookPlan {
  if (!message.id) {
    throw new Error(localize("hooks:plan.callIdMissing"));
  }
  const ids = message.tool_calls?.map(requireCallId) ?? [];
  if (new Set(ids).size !== ids.length) {
    throw new Error(localize("agent:batch.duplicateCallId"));
  }
  return {
    hookIndex: 0,
    kind: "tools",
    original: message.id,
    parallel,
    replaceMessageId: message.id,
    responseEmitted: false,
    stage: "before",
    toolIndex: 0,
  };
}
export function originalResponse(plan: ToolHookPlan, messages: BaseMessage[]) {
  const message =
    typeof plan.original === "string"
      ? messages.findLast(({ id }) => id === plan.original)
      : mapStoredMessageToChatMessage(plan.original);
  if (!message || !AIMessage.isInstance(message)) {
    throw new Error(localize("hooks:plan.invalid"));
  }
  return message;
}
export function nextToolStage(plan: ToolHookPlan, toolCount: number): ToolHookPlan {
  const { parallel } = plan;
  if (plan.stage === "before") {
    const nextIndex = plan.toolIndex + 1;
    return parallel && nextIndex < toolCount
      ? { ...plan, hookIndex: 0, toolIndex: nextIndex }
      : { ...plan, hookIndex: 0, stage: "original", toolIndex: parallel ? 0 : plan.toolIndex };
  }
  if (plan.stage !== "after") {
    throw new Error(localize("hooks:plan.originalExecutionCannotBeSkipped"));
  }
  return parallel
    ? { ...plan, hookIndex: 0, toolIndex: plan.toolIndex + 1 }
    : { ...plan, hookIndex: 0, stage: "before", toolIndex: plan.toolIndex + 1 };
}
export function requireCallId(call: ToolCall) {
  if (!call.id) {
    throw new Error(localize("hooks:plan.callIdMissingForTool", { toolName: call.name }));
  }
  return call.id;
}
