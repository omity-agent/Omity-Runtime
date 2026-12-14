import { DomainError } from "../../../failures/domain";
import { localize } from "../../../i18n/server";
import type { ModelPrefixSettings, ModelSettings, Settings } from "../../../types";
import type { PromptSelection } from "../../configuration/prompts/selection";
import type { LoadedMcp } from "../../mcp/tools/catalog";
import {
  emptyMcpToolSnapshot,
  type McpToolSnapshot,
  snapshotMcpTools,
} from "../../mcp/tools/definitions";
export interface SessionDefinition {
  inheritedPromptCacheKey?: string;
  hookOverrides?: Record<string, boolean>;
  prefix: {
    model: ModelPrefixSettings | null;
    systemPrompt: string;
    tools: McpToolSnapshot;
  };
  promptSelection?: PromptSelection;
}
export function createSessionDefinition(
  settings: Settings,
  mcp: LoadedMcp,
  session: { cwd: string; session: string },
  overrides: {
    hooks?: Record<string, boolean>;
    promptSelection?: PromptSelection;
    servers?: Record<string, boolean>;
  } = {},
): SessionDefinition {
  const ids = new Set(settings.hooks.map(({ id }) => id));
  for (const id of Object.keys(overrides.hooks ?? {})) {
    if (!ids.has(id)) {
      throw new DomainError(
        "HOOK_SELECTION_INVALID",
        localize("database:session.hookMissing", {
          hookId: id,
        }),
      );
    }
  }
  return {
    hookOverrides: overrides.hooks,
    prefix: {
      model: snapshotModel(settings.model),
      systemPrompt: settings.agent.systemPrompt,
      tools: snapshotMcpTools(mcp, session, overrides.servers),
    },
    promptSelection: overrides.promptSelection,
  };
}
export function emptySessionDefinition(): SessionDefinition {
  return {
    prefix: {
      model: null,
      systemPrompt: "",
      tools: emptyMcpToolSnapshot(),
    },
  };
}
export function restoreSessionOverrides(
  settings: Settings,
  definition: SessionDefinition,
): Settings {
  const overrides = new Map(Object.entries(definition.hookOverrides ?? {}));
  return {
    ...settings,
    hooks: settings.hooks.map((rule) => ({
      ...rule,
      enable: overrides.get(rule.id) ?? rule.enable,
    })),
    model: {
      ...restoreSessionModel(settings.model, definition.prefix.model),
      promptCacheKey: definition.inheritedPromptCacheKey,
    },
  };
}
export function refreshSessionDefinition(
  settings: Settings,
  definition: SessionDefinition,
): SessionDefinition {
  return {
    inheritedPromptCacheKey: definition.inheritedPromptCacheKey,
    prefix: {
      model: snapshotModel(settings.model),
      systemPrompt: settings.agent.systemPrompt,
      tools: definition.prefix.tools,
    },
    promptSelection: definition.promptSelection,
  };
}
export function snapshotModel(settings: ModelSettings): ModelPrefixSettings {
  const shared = {
    model: settings.model,
    reasoning_effort: settings.reasoning_effort,
    verbosity: settings.verbosity,
  };
  return settings.adapter === "codex"
    ? { ...shared, adapter: settings.adapter }
    : {
        ...shared,
        adapter: settings.adapter,
        baseURL: settings.baseURL,
      };
}
export function restoreSessionModel(
  current: ModelSettings,
  snapshot: ModelPrefixSettings | null,
): ModelSettings {
  if (!snapshot) {
    throw new Error(localize("database:session.modelPrefixSnapshotMissing"));
  }
  const runtime = {
    maxConcurrentRequests: current.maxConcurrentRequests,
    retryDelayMs: current.retryDelayMs,
    streamIdleTimeoutMs: current.streamIdleTimeoutMs,
    temperature: current.temperature,
  };
  if (snapshot.adapter === "codex") {
    return { ...runtime, ...snapshot };
  }
  if (current.adapter === "codex") {
    throw new Error(localize("database:session.apiKeyEnvironmentMissing"));
  }
  return {
    ...runtime,
    ...snapshot,
    apiKeyEnv: current.apiKeyEnv,
  };
}
