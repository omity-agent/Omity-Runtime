import { isJSONObject } from "es-toolkit";

import type { HookToolOutput } from "../domain/execution/hookOutputs";
import type { HookPlanning } from "../domain/execution/runStore";
import type { RunLogger } from "../domain/logging";
import type { HookRule, HookWhen } from "../domain/settings/hookPolicy";
import type { RuntimeTool } from "../domain/tools/contract";
import { localize } from "../i18n/server";
import { createHookCallId, hookCallDetails } from "./callIdentity";
type ResolveInput = (rule: HookRule, toolOutputs: readonly HookToolOutput[]) => unknown;
export class HookRuntime {
  private readonly rulesByTarget = new Map<string, Record<HookWhen, HookRule[]>>();
  private readonly toolNames: Set<string>;
  constructor(
    rules: HookRule[],
    tools: RuntimeTool[],
    private readonly resolveInput: ResolveInput,
    private readonly logger: Pick<RunLogger, "debug">,
    private readonly sessionId: string,
    private readonly freeformToolParameters: ReadonlyMap<string, string>,
  ) {
    this.toolNames = new Set(tools.map((tool) => tool.name));
    if (this.toolNames.size !== tools.length) {
      throw new Error(localize("hooks:runtime.duplicateToolName"));
    }
    for (const rule of rules) {
      if (!Number.isInteger(rule.runLimit) || rule.runLimit < -1) {
        throw new Error(localize("hooks:runtime.runLimitInvalid", { hookId: rule.id }));
      }
      if (rule.enable !== false) {
        this.requireTool(rule.tool, `Hook ${rule.id}`);
        if (rule.target !== "agent") {
          this.requireTool(rule.target, localize("hooks:runtime.targetLabel", { hookId: rule.id }));
        }
        const stages = this.rulesByTarget.getOrInsertComputed(rule.target, () => ({
          after: [],
          before: [],
        }));
        stages[rule.when].push(rule);
      }
    }
  }
  get enabled() {
    return this.rulesByTarget.size > 0;
  }
  ruleAt(target: string, when: HookWhen, index: number) {
    return this.rulesByTarget.get(target)?.[when][index];
  }
  reserve(
    quota: HookPlanning,
    rule: HookRule,
    sourceId: string,
    runId: number,
    outputs: HookToolOutput[],
  ) {
    if (!quota.consume(rule.id, rule.runLimit)) {
      return null;
    }
    const details = hookCallDetails(rule, sourceId),
      call = this.resolveCall(
        rule,
        createHookCallId(this.sessionId, runId.toString(), details),
        outputs,
      );
    this.logger.debug(localize("hooks:runtime.nodeStarted"), {
      hookId: rule.id,
      sourceId,
      trigger: details.trigger,
    });
    return call;
  }
  private resolveCall(rule: HookRule, id: string, toolOutputs: readonly HookToolOutput[]) {
    const input = this.resolveInput(rule, toolOutputs),
      freeform = this.freeformToolParameters.has(rule.tool),
      call = { toolCallId: id, toolName: rule.tool, type: "tool-call" as const };
    if (freeform && typeof input === "string") {
      return { ...call, input };
    }
    if (!freeform && isJSONObject(input)) {
      return { ...call, input };
    }
    throw new TypeError(
      localize(freeform ? "hooks:runtime.textInputRequired" : "hooks:runtime.objectInputRequired", {
        hookId: rule.id,
        toolName: rule.tool,
      }),
    );
  }
  private requireTool(name: string, description: string) {
    if (!this.toolNames.has(name)) {
      throw new Error(
        localize("hooks:runtime.toolMissing", { source: description, toolName: name }),
      );
    }
  }
}
