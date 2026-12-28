import { z } from "zod";

import type { AskUserRequest } from "../../domain/session/questionnaire";
import { defineTool, type RuntimeTool, type ToolContext } from "../../domain/tools/contract";
import type { BuiltInPreferences } from "./metadata";
export type { AskUserRequest } from "../../domain/session/questionnaire";
type AskUserHandler = (request: AskUserRequest, config: ToolContext) => Promise<unknown>;
export function createAskUserTools(settings: BuiltInPreferences, handler: AskUserHandler) {
  const tools: RuntimeTool[] = [],
    { choice } = settings,
    open = settings.open_ended;
  if (choice?.enabled) {
    const { multiple, options, question } = choice.parameters;
    tools.push(
      defineTool(
        async (input, config) =>
          JSON.stringify(
            await handler({ ...input, callId: config.callId, kind: "choice" }, config),
          ),
        {
          description: choice.description,
          name: choice.name,
          schema: z.strictObject({
            multiple: z.boolean().describe(multiple.description),
            options: z
              .array(z.string().min(options.minLength).describe(options.itemDescription))
              .min(options.minItems)
              .describe(options.description),
            question: z.string().min(question.minLength).describe(question.description),
          }),
        },
      ),
    );
  }
  if (open?.enabled) {
    const { question } = open.parameters;
    tools.push(
      defineTool(
        async (input, config) =>
          JSON.stringify(
            await handler({ ...input, callId: config.callId, kind: "open_ended" }, config),
          ),
        {
          description: open.description,
          name: open.name,
          schema: z.strictObject({
            question: z.string().min(question.minLength).describe(question.description),
          }),
        },
      ),
    );
  }
  return tools;
}
