import type { SessionOptions } from "../../contracts/results";
import { loadConfiguredHookRules } from "../../infrastructure/configuration/hooks/rules";
import { readSkillCatalog } from "../../infrastructure/configuration/prompts/skillCatalog";
import {
  prioritizeSettingsProfile,
  type SettingsContext,
} from "../../infrastructure/configuration/settings/context";
import {
  loadAgentSettings,
  loadModelSettings,
} from "../../infrastructure/configuration/settings/load";
import { readProfileToolboxOptions } from "../../infrastructure/mcp/configuration";
export function availableSessionOptions(
  context: SettingsContext,
  profile?: string,
): SessionOptions {
  const selected = prioritizeSettingsProfile(context, profile),
    agent = loadAgentSettings(selected),
    { model, reasoning_effort: reasoningEffort, verbosity } = loadModelSettings(selected);
  return {
    ...readProfileToolboxOptions(selected),
    hooks: loadConfiguredHookRules(selected).map(({ id, enable, description }) => ({
      description,
      enable: enable ?? true,
      id,
    })),
    model,
    prompts: agent.prompts.map((id) => ({ enable: true, id })),
    reasoningEffort,
    skills: Array.from(readSkillCatalog(agent.skills), ([id, { description }]) => ({
      description,
      enable: false,
      id,
    })),
    verbosity,
  };
}
