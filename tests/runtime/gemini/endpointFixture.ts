import type { ModelToolDefinition } from "../../../src/infrastructure/mcp/tools/definitions";
import { modelEndpoint } from "../support/modelEndpoint";
export const geminiApis = ["interactions", "generate-content"] as const;
export type GeminiApi = (typeof geminiApis)[number];
export const echoDefinition: ModelToolDefinition = {
  description: "Echo application text",
  freeform: false,
  inputSchema: {
    properties: { text: { type: "string" } },
    required: ["text"],
    type: "object",
  },
  name: "echo",
};
export function geminiWire(api: GeminiApi, responses: Response[] = []) {
  return modelEndpoint(api, "gemini-3-flash-preview", responses);
}
