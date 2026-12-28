import { z } from "zod";

import { countTokens } from "../../domain/conversation/tokenizer";
import { defineTool } from "../../domain/tools/contract";
import type { BuiltInPreferences } from "./metadata";
export function createTitleTool(settings: NonNullable<BuiltInPreferences["update_title"]>) {
  const { title } = settings.parameters,
    range = `${title.minTokens.toString()}–${title.maxTokens.toString()} tokens`,
    titleTool = defineTool(
      ({ title: input }, config) => {
        config.signal.throwIfAborted();
        const normalized = input.trim(),
          tokens = countTokens(normalized);
        if (tokens < title.minTokens || tokens > title.maxTokens) {
          throw new Error(`${settings.errors.invalidLength} (${range})`);
        }
        return "ok";
      },
      {
        builtInTool: "update_title",
        description: settings.description,
        name: settings.name,
        schema: z.strictObject({
          title: z.string().describe(title.description),
        }),
      },
    );
  return titleTool;
}
