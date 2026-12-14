import type { HookRule } from "../../../types";
import type {
  parseAgentSettings,
  parseAppSettings,
  parseMainSettings,
  parseModelSettings,
} from "./schema";
export type AppSettings = ReturnType<typeof parseAppSettings>;
export type AgentSettings = ReturnType<typeof parseAgentSettings>;
type ParsedModel = ReturnType<typeof parseModelSettings>;
type ParsedMain = ReturnType<typeof parseMainSettings>;
export type ModelSettings =
  | Exclude<ParsedModel, { adapter: "codex" }>
  | (Extract<ParsedModel, { adapter: "codex" }> & { apiKeyEnv?: never; baseURL?: never });
type FrozenModel<T> = T extends ModelSettings
  ? Omit<
      T,
      "apiKeyEnv" | "maxConcurrentRequests" | "streamIdleTimeoutMs" | "retryDelayMs" | "temperature"
    >
  : never;
export type ModelPrefixSettings = FrozenModel<ModelSettings>;
export type Settings = ParsedMain &
  Pick<AgentSettings, "toolExecution" | "toolOutput"> & {
    model: ModelSettings & { promptCacheKey?: string };
    hooks: HookRule[];
    agent: {
      recursionLimit: number;
      systemPrompt: string;
    };
  };
