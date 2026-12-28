import { z } from "zod";

import { defineTool, type ToolContext, type ToolResult } from "../../domain/tools/contract";
import { localize } from "../../i18n/server";
import { type AskUserRequest, createAskUserTools } from "./askUser";
import type { BuiltInPreferences } from "./metadata";
import { createTitleTool } from "./validateTitle";
export interface SubagentRequest {
  prompt: string;
  id?: string | null;
}
export interface DelegationContext extends ToolContext {
  builtIns: ReadonlySet<string>;
}
export interface BuiltInToolOptions {
  subagent?: (input: SubagentRequest, context: DelegationContext) => Promise<ToolResult>;
  askUser?: (request: AskUserRequest, sessionId: string, signal?: AbortSignal) => Promise<unknown>;
}
export function loadBuiltInTools(settings: BuiltInPreferences, options: BuiltInToolOptions) {
  const tools = createAskUserTools(settings, (request, config) =>
      options.askUser
        ? options.askUser(request, config.sessionId, config.signal)
        : Promise.reject(new Error(localize("toolbox:askUser.channelUnavailable"))),
    ),
    { subagent } = settings;
  if (subagent?.enabled) {
    const { id, prompt } = subagent.parameters;
    tools.push(
      defineTool(
        (input, context) => {
          if (!options.subagent) {
            throw new Error(localize("toolbox:subagent.unavailable"));
          }
          return options.subagent(input, {
            ...context,
            builtIns: new Set(tools.map((tool) => tool.name)),
          });
        },
        {
          description: subagent.description,
          name: subagent.name,
          schema: z.strictObject({
            id: z.string().trim().nullish().describe(id.description),
            prompt: z.string().regex(/\S/u).describe(prompt.description),
          }),
        },
      ),
    );
  }
  if (settings.update_title?.enabled) {
    tools.push(createTitleTool(settings.update_title));
  }
  for (const preferences of Object.values<BuiltInPreferences[keyof BuiltInPreferences]>(settings)) {
    if (preferences?.defer_loading) {
      const tool = tools.find(({ name }) => name === preferences.name);
      if (tool) {
        tool.deferLoading = true;
      }
    }
  }
  return tools;
}
