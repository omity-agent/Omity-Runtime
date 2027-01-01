import { join } from "node:path";

import { once } from "es-toolkit";

import type { AgentSettings } from "../../../domain/settings/definition";
import type { PromptSelection } from "../../../domain/settings/promptSelection";
import { DomainError } from "../../../failures/domain";
import { localize } from "../../../i18n/server";
import { abbreviateHomePath, portablePath } from "../configuredPath";
import {
  formatPlaceholder,
  namedPlaceholders,
  type PlaceholderBindings,
  readSettingsText,
} from "../placeholders";
import type { SettingsContext } from "../settings/context";
import { resolveLayeredSettingsText } from "../settings/files";
import { readSkillCatalog, renderSkillBlock, renderSkillIndex } from "./skillCatalog";
export interface PromptComposition {
  kind: "submission" | "profile";
  selection?: PromptSelection;
}
export function resolvePromptTemp(prompt: string, temp: string) {
  const path = portablePath(temp, abbreviateHomePath);
  return prompt.replaceAll(formatPlaceholder("temp"), () => path);
}
export function composeSystemPrompt(
  context: SettingsContext,
  agent: AgentSettings,
  placeholders: PlaceholderBindings,
  composition?: PromptComposition,
) {
  const { disabledPrompts, enabledSkills } = composition?.selection ?? {},
    omitted = new Set(disabledPrompts),
    included = new Set(enabledSkills);
  if (composition?.kind === "submission") {
    for (const id of omitted) {
      if (!agent.prompts.includes(id)) {
        throw new DomainError(
          "PROMPT_SELECTION_INVALID",
          localize("errors:prompts.unknownPrompt", { promptName: id }),
        );
      }
    }
  }
  const skills = once(() => readSkillCatalog(agent.skills)),
    options = {
      ...placeholders,
      dynamic: namedPlaceholders({
        skills: once(() => renderSkillIndex(agent.skills, skills(), included)),
        toolOutputMaxImagePixels: () => agent.toolOutput.maxImagePixels,
        toolOutputMaxTokens: () => agent.toolOutput.maxTokens,
      }),
      formatPath: abbreviateHomePath,
    },
    sections = agent.prompts
      .filter((id) => !omitted.has(id))
      .map((id) =>
        readSettingsText(
          resolveLayeredSettingsText(context, "profile", join("prompts", id)),
          options,
        ).trimEnd(),
      );
  if (included.size > 0) {
    const installed = skills();
    for (const id of included) {
      if (composition?.kind === "submission" && !installed.has(id)) {
        throw new DomainError(
          "PROMPT_SELECTION_INVALID",
          localize("errors:prompts.unknownSkill", { skillName: id }),
        );
      }
    }
    for (const [id, skill] of installed) {
      if (included.has(id)) {
        sections.push(renderSkillBlock(skill));
      }
    }
  }
  return sections.join("\n\n");
}
