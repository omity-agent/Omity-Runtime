import { type loadMcpTools, ToolException } from "@langchain/mcp-adapters";

import { errorMessage } from "../../../failures/thrownValues";
import { localize } from "../../../i18n/server";
import type { McpOperations } from "../client/protocol";
type LangChainClient = Parameters<typeof loadMcpTools>[1];
export function langChainClient(client: McpOperations): LangChainClient {
  const adapter: Pick<LangChainClient, keyof McpOperations> = {
    async callTool(params, options) {
      let result: Awaited<ReturnType<McpOperations["callTool"]>>;
      try {
        result = await client.callTool(params, options);
      } catch (error) {
        throw new ToolException(errorMessage(error), error);
      }
      if (result.isError && result.content.length === 0) {
        throw new ToolException(localize("mcp:tools.executionFailed"));
      }
      return result;
    },
    getProtocolEra: () => client.getProtocolEra(),
    listTools: (params, options) => client.listTools(params, options),
    readResource: (params, options) => client.readResource(params, options),
  };
  // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- loadMcpTools requires the SDK client type but only uses these MCP operations.
  return adapter as LangChainClient;
}
