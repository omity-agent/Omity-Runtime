import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { type CapabilityOption, sessionOptionsSchema } from "../../../../../contracts/results";
import {
  changePromptSelection,
  type PromptSelection,
} from "../../../../../domain/settings/promptSelection";
import { request } from "../../../services/httpTransport";
import type { useNewSessionDraft } from "../../../services/preparation/editorState";

export type { CapabilityOption } from "../../../../../contracts/results";

type Preferences = Pick<ReturnType<typeof useNewSessionDraft>, "draft" | "loading" | "update">;

function withEnabled(option: CapabilityOption, enable = option.enable) {
  return enable === option.enable ? option : { ...option, enable };
}

function useCapabilityGroup(
  { draft, update }: Preferences,
  key: "builtInOverrides" | "hookOverrides" | "mcpOverrides",
  available?: CapabilityOption[],
) {
  const values = draft[key],
    options = useMemo(
      () => (available ?? []).map((option) => withEnabled(option, values?.[option.id])),
      [available, values],
    );
  return {
    options,
    onChange: (id: string, enable: boolean) =>
      update((current) => ({ [key]: { ...current[key], [id]: enable } })),
    overrides: () => Object.fromEntries(options.map(({ id, enable }) => [id, enable])),
  };
}

function usePromptGroup(
  { draft, update }: Preferences,
  key: keyof PromptSelection,
  available?: CapabilityOption[],
) {
  const ids = draft.promptSelection?.[key],
    active = key === "enabledSkills",
    options = useMemo(() => {
      const selected = new Set(ids);
      return (available ?? []).map((option) =>
        selected.has(option.id) ? withEnabled(option, active) : option,
      );
    }, [active, available, ids]);
  return {
    options,
    onChange: (id: string, enable: boolean) =>
      update((current) => ({
        promptSelection: changePromptSelection(current.promptSelection, key, id, enable === active),
      })),
    selected: () => options.filter(({ enable }) => enable === active).map(({ id }) => id),
  };
}

export function useSessionPreferences(preparation: Preferences) {
  const { draft, loading, update } = preparation,
    { profile } = draft,
    { data, error, isSuccess, isFetching, refetch } = useQuery({
      enabled: !loading,
      queryFn: ({ signal }) =>
        request("/api/session-options", sessionOptionsSchema, {
          method: "GET",
          query: profile === undefined ? undefined : new URLSearchParams({ profile }),
          signal,
        }),
      queryKey: ["sessionOptions", profile ?? null],
    }),
    ready = !loading && isSuccess && !isFetching,
    modelInput = (key: "models" | "reasoningEfforts" | "verbosities", configured?: string) => ({
      onChange: (value: string) =>
        update((current) => ({ [key]: { ...current[key], [profile ?? ""]: value } })),
      value: draft[key]?.[profile ?? ""] ?? configured ?? "",
    }),
    model = modelInput("models", data?.model),
    reasoningEffort = modelInput("reasoningEfforts", data?.reasoningEffort),
    verbosity = modelInput("verbosities", data?.verbosity),
    builtInTools = useCapabilityGroup(preparation, "builtInOverrides", data?.builtInTools),
    hooks = useCapabilityGroup(preparation, "hookOverrides", data?.hooks),
    mcpServers = useCapabilityGroup(preparation, "mcpOverrides", data?.mcpServers),
    prompts = usePromptGroup(preparation, "disabledPrompts", data?.prompts),
    skills = usePromptGroup(preparation, "enabledSkills", data?.skills);
  return {
    builtInTools,
    hooks,
    mcpServers,
    prompts,
    skills,
    model,
    reasoningEffort,
    verbosity,
    error,
    ready,
    reload: refetch,
    valid: ready && model.value.trim().length > 0,
    submission() {
      return {
        builtInOverrides: builtInTools.overrides(),
        hookOverrides: hooks.overrides(),
        mcpOverrides: mcpServers.overrides(),
        model: model.value.trim(),
        promptSelection: {
          disabledPrompts: prompts.selected(),
          enabledSkills: skills.selected(),
        },
        reasoningEffort: reasoningEffort.value,
        verbosity: verbosity.value,
      };
    },
  };
}
