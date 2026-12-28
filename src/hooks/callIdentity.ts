import { createHash } from "node:crypto";

import type { HookRule, HookTrigger, HookWhen } from "../domain/settings/hookPolicy";
interface HookCallDetails {
  trigger: HookTrigger;
  sourceId: string;
  hookId: string;
}
const hookCallPattern = /^omity-hook_[A-Za-z0-9_-]{43}$/,
  hookCallPrefix = "omity-hook_";
function hookTrigger(target: string, when: HookWhen): HookTrigger {
  return `${target}:${when}`;
}
export function hookCallDetails(rule: HookRule, sourceId: string): HookCallDetails {
  return {
    hookId: rule.id,
    sourceId,
    trigger: hookTrigger(rule.target, rule.when),
  };
}
export function createHookCallId(sessionId: string, runId: string, details: HookCallDetails) {
  const identity = JSON.stringify([
      sessionId,
      runId,
      details.trigger,
      details.sourceId,
      details.hookId,
    ]),
    digest = createHash("sha256").update(identity).digest("base64url");
  return `${hookCallPrefix}${digest}`;
}
export function isHookCallId(id: string | undefined): id is string {
  return id !== undefined && hookCallPattern.test(id);
}
