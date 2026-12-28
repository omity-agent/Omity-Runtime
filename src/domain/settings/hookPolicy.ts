type HookMode = "silent" | "takeover";
export type HookWhen = "before" | "after";
export type HookTrigger = `${string}:${HookWhen}`;
export interface HookRule {
  id: string;
  enable?: boolean;
  description?: string;
  target: string;
  when: HookWhen;
  runLimit: number;
  mode: HookMode;
  tool: string;
  input: Record<string, unknown> | string;
}
