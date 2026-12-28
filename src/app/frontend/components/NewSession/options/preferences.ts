import { useQuery } from "@tanstack/react-query";

import type { SessionPreparation } from "../../../../../contracts/composition/preparation";
import { type CapabilityOption, sessionOptionsSchema } from "../../../../../contracts/results";
import {
  changePromptSelection,
  type PromptSelection,
} from "../../../../../domain/settings/promptSelection";
import { request } from "../../../services/httpTransport";
import type { useNewSessionDraft } from "../../../services/preparation/editorState";
export type { CapabilityOption } from "../../../../../contracts/results";
async function readSessionOptions(profile?: string, signal?: AbortSignal) {
  return request("/api/session-options", sessionOptionsSchema, {
    method: "GET",
    query: profile === undefined ? undefined : new URLSearchParams({ profile }),
    signal,
  });
}
function resolveCapabilities(options: CapabilityOption[], overrides?: Record<string, boolean>) {
  return options.map((option) => ({
    ...option,
    enable: overrides?.[option.id] ?? option.enable,
  }));
}
function resolveSelectedOptions(
  options: CapabilityOption[],
  ids: string[] | undefined,
  enable: boolean,
) {
  const selected = new Set(ids);
  return options.map((option) => (selected.has(option.id) ? { ...option, enable } : option));
}
export function useSessionPreferences({
  draft,
  loading,
  update,
}: Pick<ReturnType<typeof useNewSessionDraft>, "draft" | "loading" | "update">) {
  const { profile, promptSelection } = draft,
    query = useQuery({
      enabled: !loading,
      queryFn: ({ signal }) => readSessionOptions(profile, signal),
      queryKey: ["sessionOptions", profile ?? null],
    }),
    builtInTools = resolveCapabilities(query.data?.builtInTools ?? [], draft.builtInOverrides),
    hooks = resolveCapabilities(query.data?.hooks ?? [], draft.hookOverrides),
    mcpServers = resolveCapabilities(query.data?.mcpServers ?? [], draft.mcpOverrides),
    prompts = resolveSelectedOptions(
      query.data?.prompts ?? [],
      promptSelection?.disabledPrompts,
      false,
    ),
    skills = resolveSelectedOptions(query.data?.skills ?? [], promptSelection?.enabledSkills, true),
    modelInput = (key: "models" | "reasoningEfforts" | "verbosities", configured?: string) => ({
      onChange: (value: string) =>
        update((current) => ({ [key]: { ...current[key], [profile ?? ""]: value } })),
      value: draft[key]?.[profile ?? ""] ?? configured ?? "",
    }),
    model = modelInput("models", query.data?.model),
    ready = !loading && query.isSuccess && !query.isFetching,
    changeCapability = (
      kind: keyof Pick<SessionPreparation, "builtInOverrides" | "hookOverrides" | "mcpOverrides">,
      id: string,
      enable: boolean,
    ) => update((current) => ({ [kind]: { ...current[kind], [id]: enable } })),
    changeSelection = (key: keyof PromptSelection, id: string, selected: boolean) =>
      update((current) => ({
        promptSelection: changePromptSelection(current.promptSelection, key, id, selected),
      })),
    handleBuiltInChange = (id: string, enable: boolean) =>
      changeCapability("builtInOverrides", id, enable),
    handleHookChange = (id: string, enable: boolean) =>
      changeCapability("hookOverrides", id, enable),
    handleServerChange = (id: string, enable: boolean) =>
      changeCapability("mcpOverrides", id, enable);
  return {
    builtInOverrides: Object.fromEntries(builtInTools.map(({ id, enable }) => [id, enable])),
    builtInTools,
    error: query.error,
    handleBuiltInChange,
    handleHookChange,
    handlePromptChange: (id: string, enable: boolean) =>
      changeSelection("disabledPrompts", id, !enable),
    handleServerChange,
    handleSkillChange: (id: string, enable: boolean) =>
      changeSelection("enabledSkills", id, enable),
    hookOverrides: Object.fromEntries(hooks.map(({ id, enable }) => [id, enable])),
    hooks,
    mcpOverrides: Object.fromEntries(mcpServers.map(({ id, enable }) => [id, enable])),
    mcpServers,
    model,
    promptSelection: {
      disabledPrompts: prompts.filter(({ enable }) => !enable).map(({ id }) => id),
      enabledSkills: skills.filter(({ enable }) => enable).map(({ id }) => id),
    },
    prompts,
    ready,
    reasoningEffort: modelInput("reasoningEfforts", query.data?.reasoningEffort),
    reload: () => query.refetch(),
    skills,
    valid: ready && model.value.trim().length > 0,
    verbosity: modelInput("verbosities", query.data?.verbosity),
  };
}
